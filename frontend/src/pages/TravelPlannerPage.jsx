import { useEffect, useRef, useCallback, useState, useImperativeHandle } from "react";
import { useNavigate } from "react-router-dom";
import { useTravelPlanner } from "@/components/travel-planner/useTravelPlanner";
import { tripInputSummary, tripInputToPrompt } from "@/components/travel-planner/plan-types";
import TransportSection from "@/components/travel-planner/sections/TransportSection";
import HotelSection from "@/components/travel-planner/sections/HotelSection";
import MessageThread from "@/components/travel-planner/sections/MessageThread";
import { CircleCheck, Send } from "lucide-react";
import { backendUrl } from "@/lib/config";

const MODE_LABEL = { flight: "Flight", train: "Train", bus: "Bus", cab: "Cab", hotel: "Hotel" };
const POLL_INTERVAL_MS = 4000;
const SEARCH_TIMEOUT_MS = 5 * 60 * 1000;

function formatInr(value) {
    return `₹${Math.round(Number(value) || 0).toLocaleString("en-IN")}`;
}

function componentLabel(component) {
    if (component.type === "stay") return "Hotel";
    if (component.type === "activity") return "Activity";
    if (component.type === "restaurant") return "Restaurant";
    return MODE_LABEL[component.mode] ?? "Transport";
}

/* Turn "16:00" on the travel date (plus the catalog duration) into ISO timestamps. */
function journeyTimes(component, travelDate) {
    const base = travelDate || new Date().toISOString().slice(0, 10);
    const match = /^(\d{1,2}):(\d{2})$/.exec(component.departure_time ?? "");
    if (!match) return { departure: null, arrival: null };
    const departure = new Date(`${base}T00:00:00`);
    departure.setHours(Number(match[1]), Number(match[2]), 0, 0);

    let minutes = null;
    const duration = /(\d+)\s*h(?:\s*(\d+)\s*m)?/.exec(component.duration ?? "");
    if (duration) minutes = Number(duration[1]) * 60 + Number(duration[2] ?? 0);
    const arrivalMatch = /^(\d{1,2}):(\d{2})$/.exec(component.arrival_time ?? "");
    if (minutes == null && arrivalMatch) {
        minutes = Number(arrivalMatch[1]) * 60 + Number(arrivalMatch[2]) - (Number(match[1]) * 60 + Number(match[2]));
        if (minutes <= 0) minutes += 24 * 60;
    }
    const arrival = minutes == null ? null : new Date(departure.getTime() + minutes * 60000);
    return { departure: departure.toISOString(), arrival: arrival?.toISOString() ?? null };
}

function toTransportCard(component, travelDate) {
    const { departure, arrival } = journeyTimes(component, travelDate);
    const details = [
        component.train_number ? `#${component.train_number}` : null,
        component.operator,
        component.class ?? component.seat_type,
        component.route,
    ].filter(Boolean);
    return {
        name: component.name ?? `${MODE_LABEL[component.mode] ?? "Transport"} option`,
        mode: component.mode,
        price: component.price,
        booking_link: component.booking_link ?? null,
        departure_from_source: departure,
        arrival_at_destination: arrival,
        boarding_point: component.boarding_point,
        drop_point: component.drop_point,
        description: details.join(" · "),
    };
}

function bookingMessage(data) {
    const components = data.booking?.components ?? [];
    const lines = components.map((c) => {
        const quantity = c.quantity > 1 ? ` (${formatInr(c.price)} × ${c.quantity})` : "";
        return `- **${componentLabel(c)}:** ${c.name ?? c.operator ?? "Selected option"} — ${formatInr(c.line_total ?? c.price)}${quantity}`;
    });
    const total = data.booking?.cost ?? components.reduce((sum, c) => sum + (c.line_total ?? c.price), 0);
    const parts = [`**Your trip is booked!** Total: **${formatInr(total)}**`, lines.join("\n")];
    const reason = data.booking?.decision?.reason;
    if (reason) parts.push(`_Why now:_ ${reason}`);
    const contract = data.contract;
    if (contract?.app_id && contract.app_id !== "mock-app") {
        parts.push(`On-chain escrow: App ID \`${contract.app_id}\`${contract.tx_id ? `, transaction \`${contract.tx_id}\`` : ""}`);
    }
    if (components.some((c) => String(c.provider ?? "").startsWith("mock"))) {
        parts.push("_Demo mode: prices come from TraveBuddy's sample inventory, so no real tickets were purchased._");
    }
    return parts.filter(Boolean).join("\n\n");
}

export default function TravelPlannerPage() {
    const navigate = useNavigate();
    const {
        tripId,
        setTripId,
        tripInput,
        plan,
        setPlan,
        messages,
        addMessage,
        saveSession,
        resetSession,
        reviseByVoice,
        conversation,
    } = useTravelPlanner();

    const [input, setInput] = useState("");
    const [isPolling, setIsPolling] = useState(false);
    const [functionCalls, setFunctionCalls] = useState([]);
    const [decisionSummary, setDecisionSummary] = useState(null);
    const [copiedTripId, setCopiedTripId] = useState(false);
    const booked = Boolean(tripId && messages.some(m => m.bookedTripId === tripId));
    const hasInitiated = useRef(false);
    const alreadyBookedRef = useRef(false);
    const pollingIntervalRef = useRef(null);
    const pollFailuresRef = useRef(0);
    const messagesRef = useRef(messages);
    useEffect(() => { messagesRef.current = messages; }, [messages]);
    const activeRequest = useRef(null);

    const stopPolling = useCallback(() => {
        if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
        pollingIntervalRef.current = null;
        setIsPolling(false);
        setFunctionCalls([]);
    }, []);

    useEffect(() => () => {
        activeRequest.current?.abort();
        if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
    }, []);

    // Polling loop
    const pollTrip = useCallback(
        async (currentTripId) => {
            if (pollingIntervalRef.current) {
                clearInterval(pollingIntervalRef.current);
            }
            activeRequest.current?.abort();
            const controller = new AbortController();
            activeRequest.current = controller;
            pollFailuresRef.current = 0;
            setIsPolling(true);
            let pending = false;
            const tick = async () => {
                if (pending || controller.signal.aborted) return;
                pending = true;
                try {
                    const res = await fetch(`${backendUrl}/status/${currentTripId}`, {
                        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(30000)]),
                    });
                    if (res.status === 404) {
                        stopPolling();
                        setTripId(null);
                        addMessage({
                            role: "assistant",
                            text: "That trip session expired after the backend restarted. Please use Re-plan to start a fresh trip.",
                        });
                        return;
                    }
                    if (!res.ok) throw new Error(`Status request failed (${res.status})`);
                    const data = await res.json();
                    if (controller.signal.aborted) return;
                    pollFailuresRef.current = 0;

                    if (data.last_decision) {
                        const decision = data.last_decision;
                        setDecisionSummary(decision);
                        const checks = data.price_history?.length ?? 0;
                        setFunctionCalls([
                            decision.decision === "BOOK"
                                ? "Booking the selected combo…"
                                : `Monitoring prices${checks ? ` · ${checks} check${checks === 1 ? "" : "s"}` : ""} · ${decision.reason}`,
                        ]);
                    }

                    // data = { status, components, constraints, contract }
                    if (data.components) {
                        const travelDate = data.constraints?.start_date;
                        const transport = data.components.filter((c) => c.type === "transport");
                        const cabs = transport
                            .filter((c) => c.mode !== "train")
                            .map((c) => toTransportCard(c, travelDate));
                        const trains = transport
                            .filter((c) => c.mode === "train")
                            .map((c) => toTransportCard(c, travelDate));
                        const hotels = data.components
                            .filter((c) => c.type === "stay")
                            .map((c) => ({
                                name: c.name ?? "Recommended stay",
                                price: c.price,
                                booking_link: c.booking_link ?? null,
                                image_urls: [],
                                rating: c.rating ?? 4.5,
                                description: [
                                    c.area,
                                    c.room_type,
                                    (c.amenities ?? []).join(", "),
                                    c.cancellation,
                                ]
                                    .filter(Boolean)
                                    .join(" · "),
                            }));

                        setPlan((prev) => ({
                            ...prev,
                            outbound: { cabs, trains },
                            hotels,
                        }));
                    }

                    if (data.status === "NEEDS_CLARIFICATION") {
                        stopPolling();
                        addMessage({
                            role: "assistant",
                            text:
                                data.clarification_question ??
                                "I need a little more detail before searching.",
                        });
                    } else if (data.status === "AWAITING_HUMAN_APPROVAL") {
                        stopPolling();
                        addMessage({
                            role: "assistant",
                            text:
                                data.human_approval_request?.reason ??
                                "Please approve before I book this option.",
                        });
                    } else if (data.status === "FAILED") {
                        stopPolling();
                        addMessage({
                            role: "assistant",
                            text: `Trip monitoring failed: ${data.error ?? "Unknown backend error"}`,
                        });
                    } else if (data.status === "BOOKED") {
                        stopPolling();
                        const alreadyAnnounced = messagesRef.current.some((m) => m.bookedTripId === currentTripId);
                        if (!alreadyBookedRef.current && !alreadyAnnounced) {
                            alreadyBookedRef.current = true;
                            addMessage({ role: "assistant", text: bookingMessage(data), bookedTripId: currentTripId });
                        }
                    }
                } catch (e) {
                    if (controller.signal.aborted) return;
                    console.error("Polling error", e);
                    pollFailuresRef.current += 1;
                    if (pollFailuresRef.current >= 3) {
                        stopPolling();
                        addMessage({
                            role: "assistant",
                            text: `I lost the connection to the TraveBuddy backend at \`${backendUrl}\`. Make sure it is running, then send a message to resume.`,
                        });
                    }
                } finally {
                    pending = false;
                }
            };
            tick();
            pollingIntervalRef.current = setInterval(tick, POLL_INTERVAL_MS);
        },
        [setPlan, addMessage, setTripId, stopPolling],
    );

    // Make proxy / backend request to start trip
    const startTrip = useCallback(
        async (prompt, details, address = "dummy") => {
            setIsPolling(true);
            setFunctionCalls(["Agent Analyzing Request..."]);
            alreadyBookedRef.current = false;
            const controller = new AbortController();
            activeRequest.current = controller;

            try {
                const res = await fetch(`${backendUrl}/create_trip`, {
                    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]),
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        user_id: "user123",
                        query: prompt,
                        user_address: address,
                        trip_details: details
                            ? {
                                  source: details.startingPoint,
                                  destination: details.destination,
                                  start_date: details.startDate,
                                  end_date: details.endDate,
                                  adults: details.adults,
                                  children: details.children,
                                  budget: details.budget,
                                  booking_timing: details.bookingTiming,
                                  preferences: details.preferences,
                              }
                            : undefined,
                    }),
                });
                if (!res.ok) {
                    const message = await res.text();
                    addMessage({ role: "assistant", text: `Failed to initialize trip: ${message}` });
                    setIsPolling(false);
                    setFunctionCalls([]);
                    return;
                }
                const data = await res.json();
                if (controller.signal.aborted) return;
                if (data.trip_id) {
                    setTripId(data.trip_id);
                    if (data.clarification_question) {
                        addMessage({ role: "assistant", text: data.clarification_question });
                        setIsPolling(false);
                        setFunctionCalls([]);
                        return;
                    }
                    setFunctionCalls(["Searching flights, trains, buses and hotels…"]);
                    pollTrip(data.trip_id);
                } else {
                    addMessage({ role: "assistant", text: "Failed to initialize trip with agent." });
                    setIsPolling(false);
                    setFunctionCalls([]);
                }
            } catch (e) {
                if (controller.signal.aborted) return;
                console.error(e);
                addMessage({
                    role: "assistant",
                    text: `I couldn't reach the TraveBuddy backend at \`${backendUrl}\`. Start it with \`uvicorn main:app --reload\` from the \`backend\` folder, then press **Re-plan**.`,
                });
                setIsPolling(false);
                setFunctionCalls([]);
            }
        },
        [addMessage, setTripId, pollTrip],
    );

    /* ── Initial prompt on mount ── */
    useEffect(() => {
        if (!tripInput || hasInitiated.current) return;
        // Cancel the first setup during StrictMode's mount check.
        const timer = setTimeout(() => {
            hasInitiated.current = true;
            if (tripId) {
                pollTrip(tripId);
                return;
            }
            addMessage({ role: "user", text: tripInputSummary(tripInput) });
            startTrip(tripInputToPrompt(tripInput), tripInput);
        }, 0);
        return () => clearTimeout(timer);
    }, [tripInput, addMessage, startTrip, tripId, pollTrip]);

    /* ── Redirect or load saved session ── */
    useEffect(() => {
        if (!tripInput && !hasInitiated.current && !tripId) {
            navigate("/travel-planner/details", { replace: true });
        }
    }, [tripInput, navigate, tripId]);

    // Save the ID during monitoring so refresh resumes the same trip.
    useEffect(() => {
        saveSession();
    }, [saveSession]);

    async function handleSend(text) {
        if (!text.trim() || isPolling || booked) return;
        const message = text.trim();
        addMessage({ role: "user", text: message });
        setInput("");
        if (!tripId) {
            addMessage({ role: "assistant", text: "Please start a trip first." });
            return;
        }

        setIsPolling(true);
        setFunctionCalls(["Updating trip constraints..."]);
        const controller = new AbortController();
        activeRequest.current = controller;
        try {
            const res = await fetch(`${backendUrl}/trip/${tripId}/message`, {
                signal: AbortSignal.any([controller.signal, AbortSignal.timeout(SEARCH_TIMEOUT_MS)]),
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    message,
                    approved: /^(yes|approve|book|confirm|go ahead)[.!]?$/i.test(message),
                }),
            });
            if (!res.ok) {
                const error = await res.text();
                addMessage({ role: "assistant", text: `I could not update the trip: ${error}` });
                setIsPolling(false);
                setFunctionCalls([]);
                return;
            }
            const data = await res.json();
            if (controller.signal.aborted) return;
            if (data.clarification_question) {
                addMessage({ role: "assistant", text: data.clarification_question });
                setIsPolling(false);
                setFunctionCalls([]);
                return;
            }
            if (data.human_approval_request) {
                addMessage({ role: "assistant", text: data.human_approval_request.reason });
                setIsPolling(false);
                setFunctionCalls([]);
                return;
            }
            pollTrip(tripId);
        } catch (e) {
            if (controller.signal.aborted) return;
            console.error(e);
            addMessage({ role: "assistant", text: "I could not update the trip. Please try again." });
            setIsPolling(false);
            setFunctionCalls([]);
        }
    }

    useImperativeHandle(reviseByVoice, () => handleSend);

    const hasOutbound = (plan.outbound.cabs?.length ?? 0) > 0 || (plan.outbound.trains?.length ?? 0) > 0;
    const hasHotels = plan.hotels.length > 0;
    const shortTripId = tripId ? `${tripId.slice(0, 8)}…${tripId.slice(-4)}` : null;

    async function copyTripId() {
        if (!tripId) return;
        await navigator.clipboard.writeText(tripId);
        setCopiedTripId(true);
        setTimeout(() => setCopiedTripId(false), 1500);
    }

    if (!tripInput) {
        return (
            <div className="flex items-center justify-center min-h-[60vh]">
                <div className="w-10 h-10 border-3 border-[#FF5A1F] border-t-transparent rounded-full animate-spin mx-auto" />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gray-50 dark:bg-gray-950">
            <header className="border-b border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-950 px-6 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl font-bold text-gray-800 dark:text-gray-100">Travel Planner</h1>
                    {tripInput && (
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                            {tripInput.startingPoint} → {tripInput.destination} · {tripInput.startDate} to{" "}
                            {tripInput.endDate}
                        </p>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                    {tripId && (
                        <button
                            type="button"
                            onClick={copyTripId}
                            title={tripId}
                            className="px-4 py-2 text-xs font-semibold rounded-full border border-[#FF5A1F]/30 bg-[#FF5A1F]/10 text-[#FF5A1F] hover:bg-[#FF5A1F]/15 transition"
                        >
                            Trip ID: {copiedTripId ? "Copied!" : shortTripId}
                        </button>
                    )}
                    <button
                        onClick={() => {
                            conversation.current?.end();
                            resetSession();
                            navigate("/travel-planner/details");
                        }}
                        className="px-4 py-2 text-xs font-semibold rounded-full border border-gray-200 dark:border-gray-800 hover:bg-gray-100 dark:hover:bg-gray-800 transition"
                    >
                        &#8635; Re-plan
                    </button>
                </div>
            </header>

            {isPolling && functionCalls.length > 0 && (
                <div className="sticky top-[65px] z-20 flex flex-wrap gap-2 px-6 py-3 bg-gray-50/90 dark:bg-gray-950/90 backdrop-blur-md">
                    {functionCalls.map((call, i) => (
                        <span
                            key={i}
                            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-[#FF5A1F]/10 text-[#FF5A1F] animate-pulse"
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-current" />
                            {call}
                        </span>
                    ))}
                </div>
            )}

            <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 pb-36 space-y-8">
                <MessageThread messages={messages} isStreaming={isPolling} />
                {decisionSummary && (
                    <section className="tp-section border border-gray-200 dark:border-gray-800 rounded-xl p-4 bg-white dark:bg-gray-900">
                        <div className="flex items-start gap-3">
                            <CircleCheck className="w-5 h-5 text-[#FF5A1F] mt-0.5" />
                            <div className="min-w-0">
                                <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
                                    Decision Engine Recommendation
                                </h2>
                                <p className="text-sm text-gray-600 dark:text-gray-300 mt-1">
                                    {decisionSummary.decision === "BOOK"
                                        ? "Best combo selected for booking"
                                        : "Watching prices before booking"}{" "}
                                    · {Math.round((decisionSummary.confidence ?? 0) * 100)}% confidence
                                </p>
                                {decisionSummary.cost != null && (
                                    <p className="text-sm font-semibold text-[#FF5A1F] mt-2">
                                        Selected total: {formatInr(decisionSummary.cost)}
                                    </p>
                                )}
                                {decisionSummary.itinerary && (
                                    <div className="mt-4 space-y-4">
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                            <div className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3">
                                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                                    Route
                                                </p>
                                                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                                                    {decisionSummary.itinerary.route}
                                                </p>
                                            </div>
                                            <div className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3">
                                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                                    Stay
                                                </p>
                                                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                                                    {decisionSummary.itinerary.nights} night(s)
                                                </p>
                                            </div>
                                            <div className="rounded-lg bg-gray-50 dark:bg-gray-800 p-3">
                                                <p className="text-xs text-gray-500 dark:text-gray-400">
                                                    Checkout
                                                </p>
                                                <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                                                    {decisionSummary.itinerary.checkout_date}
                                                </p>
                                            </div>
                                        </div>
                                        <div>
                                            <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">
                                                Booking Timeline
                                            </h3>
                                            <div className="space-y-2">
                                                {(decisionSummary.itinerary.timeline ?? []).map((item, index) => (
                                                    <div
                                                        key={index}
                                                        className="rounded-lg border border-gray-100 dark:border-gray-800 p-3"
                                                    >
                                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                                            <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
                                                                {item.title}
                                                            </p>
                                                            <span className="text-xs text-gray-500 dark:text-gray-400">
                                                                {item.date} · {item.time}
                                                            </span>
                                                        </div>
                                                        <ul className="mt-2 space-y-1">
                                                            {(item.details ?? []).map((detail, detailIndex) => (
                                                                <li
                                                                    key={detailIndex}
                                                                    className="text-xs text-gray-600 dark:text-gray-300"
                                                                >
                                                                    {detail}
                                                                </li>
                                                            ))}
                                                        </ul>
                                                        {item.booking_required && (
                                                            <span className="inline-flex mt-2 px-2 py-1 rounded-full text-xs bg-[#FF5A1F]/10 text-[#FF5A1F]">
                                                                Booking slot needed
                                                            </span>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                        {decisionSummary.itinerary.bookable_public_places?.length > 0 && (
                                            <div>
                                                <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100 mb-2">
                                                    Public Place Booking Options
                                                </h3>
                                                <div className="flex flex-wrap gap-2">
                                                    {decisionSummary.itinerary.bookable_public_places.map(
                                                        (place, index) => (
                                                            <span
                                                                key={index}
                                                                className="px-3 py-1 rounded-full text-xs bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200"
                                                            >
                                                                {place.name}:{" "}
                                                                {place.booking_option ??
                                                                    "Reservation available"}
                                                            </span>
                                                        ),
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                                {decisionSummary.selected_components && (
                                    <div className="flex flex-wrap gap-2 mt-3">
                                        {decisionSummary.selected_components.map((component, index) => (
                                            <span
                                                key={index}
                                                className="px-3 py-1 rounded-full text-xs bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200"
                                            >
                                                {componentLabel(component)}:{" "}
                                                {component.name ?? component.operator ?? "Selected option"} ·{" "}
                                                {formatInr(component.line_total ?? component.price)}
                                                {component.quantity > 1 && (
                                                    <span className="text-gray-400">
                                                        {" "}
                                                        ({formatInr(component.price)} × {component.quantity})
                                                    </span>
                                                )}
                                            </span>
                                        ))}
                                    </div>
                                )}
                                <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">
                                    The lists below are candidates. Only this selected combo is used when
                                    booking executes.
                                </p>
                            </div>
                        </div>
                    </section>
                )}
                {hasOutbound && <TransportSection title="Transport Candidates" transports={plan.outbound} />}
                {hasHotels && <HotelSection hotels={plan.hotels} />}
            </div>

            <div className="fixed bottom-0 left-0 right-0 z-40 p-4 md:p-6 pointer-events-none">
                <div className="max-w-3xl mx-auto pointer-events-auto">
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            if (input.trim() && !isPolling && !booked) conversation.current?.waitForTypedReply();
                            handleSend(input);
                        }}
                        className="flex gap-2 bg-white/80 dark:bg-gray-900/80 backdrop-blur-lg p-2 rounded-full border border-gray-200 dark:border-gray-800 shadow-2xl"
                    >
                        <input
                            className="min-w-0 flex-1 bg-transparent px-5 py-3 text-sm outline-none placeholder:text-gray-400 dark:text-gray-100"
                            placeholder={
                                booked ? "Trip complete. Select Re-plan to start again." :
                                isPolling ? "Waiting for booking execution…" : "Ask for changes or details…"
                            }
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            disabled={isPolling || booked}
                        />
                        <button
                            type="submit"
                            aria-label="Send message"
                            disabled={isPolling || booked || !input.trim()}
                            className="px-5 py-3 rounded-full bg-[#FF5A1F] text-white font-semibold text-sm hover:bg-[#e14f1c] disabled:opacity-30 transition"
                        >
                            <Send className="w-4 h-4" />
                        </button>
                    </form>
                </div>
            </div>
        </div>
    );
}
