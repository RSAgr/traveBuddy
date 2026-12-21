import { voiceBase } from "./voice/endpoint";
import { useState, useRef, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import { MapPin, ChevronRight, Plane } from "lucide-react";
import { useTravelPlanner } from "./useTravelPlanner";
import { backendUrl } from "@/lib/config";

/* ─── Custom Places Autocomplete Input ─── */
function PlacesInput({ placeholder, value, onSelect, autoFocus }) {
    const [predictions, setPredictions] = useState([]);
    const [showDropdown, setShowDropdown] = useState(false);
    const [loading, setLoading] = useState(false);
    const debounceRef = useRef(null);
    const wrapperRef = useRef(null);

    useEffect(() => () => clearTimeout(debounceRef.current), []);

    // Close dropdown on outside click
    useEffect(() => {
        function handleClick(e) {
            if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
                setShowDropdown(false);
            }
        }
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, []);

    const fetchPredictions = useCallback(async (input) => {
        if (input.trim().length < 2) {
            setPredictions([]);
            return;
        }
        setLoading(true);
        try {
            const res = await fetch(`${backendUrl}/places/autocomplete`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ input }),
            });
            const data = await res.json();
            if (!res.ok) {
                console.error("[Places] Error:", data);
                setPredictions([]);
            } else {
                setPredictions(data.predictions ?? []);
            }
        } catch (e) {
            console.error("[Places] Fetch failed:", e);
        } finally {
            setLoading(false);
        }
    }, []);

    function handleChange(text) {
        onSelect(text); // keep parent in sync so "Continue" enables
        setShowDropdown(true);

        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => fetchPredictions(text), 300);
    }

    function handleSelect(prediction) {
        onSelect(prediction.description);
        setShowDropdown(false);
        setPredictions([]);
    }

    const inputClass =
        "w-full px-5 py-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 " +
        "placeholder:text-gray-400 outline-none focus:ring-2 focus:ring-[#FF5A1F]/40 focus:border-[#FF5A1F] transition-all text-sm";

    return (
        <div ref={wrapperRef} className={`relative ${showDropdown ? "z-20" : ""}`}>
            <input
                type="text"
                className={inputClass}
                placeholder={placeholder}
                value={value}
                onChange={(e) => handleChange(e.target.value)}
                onFocus={() => predictions.length > 0 && setShowDropdown(true)}
                autoFocus={autoFocus}
            />

            {/* Dropdown */}
            {showDropdown && (predictions.length > 0 || loading) && (
                <div className="absolute z-50 top-full left-0 right-0 mt-1 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl overflow-hidden">
                    {loading && (
                        <div className="px-4 py-3 text-xs text-gray-400 flex items-center gap-2">
                            <span className="w-3 h-3 border-2 border-[#FF5A1F] border-t-transparent rounded-full animate-spin" />
                            Searching…
                        </div>
                    )}
                    {predictions.map((p) => (
                        <button
                            key={p.place_id}
                            type="button"
                            onClick={() => handleSelect(p)}
                            className="w-full text-left px-4 py-3 text-sm text-gray-700 dark:text-gray-200
                                       hover:bg-[#FFF5F0] dark:hover:bg-[#FF5A1F]/10 transition-colors
                                       flex items-center gap-3 border-b border-gray-100 dark:border-gray-800 last:border-b-0"
                        >
                            <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
                            {p.description}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}

/* ─── Sub-components ─── */

function NextButton({ onClick, disabled, label = "Continue" }) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className="mt-4 inline-flex items-center gap-2 px-6 py-2.5 rounded-full bg-[#FF5A1F] text-white font-semibold text-sm
                       hover:bg-[#e14f1c] disabled:opacity-30 disabled:cursor-not-allowed
                       transition-all duration-200 shadow-lg shadow-[#FF5A1F]/20 hover:shadow-[#FF5A1F]/40 hover:scale-[1.02]"
        >
            {label}
            <ChevronRight className="w-4 h-4" />
        </button>
    );
}

/* ─── Main Wizard ─── */
export default function TripFormWizard() {
    const navigate = useNavigate();
    const { tripInput, setTripInput, conversation } = useTravelPlanner();
    const [step, setStep] = useState(0);
    const [gemini, setGemini] = useState(null);
    useEffect(() => {
        const controller = new AbortController();
        fetch(`${voiceBase}/voice/config`, { signal: controller.signal }).then(r => r.json())
            .then(config => {
                setGemini(config.gemini === true);
            }).catch(() => {
                if (!controller.signal.aborted) setGemini(false);
            });
        return () => controller.abort();
    }, []);
    const [details, setDetails] = useState({
        startingPoint: "",
        destination: "",
        startDate: "",
        endDate: "",
        adults: 1,
        children: 0,
        budget: "",
        bookingTiming: "balanced",
        preferences: "",
    });

    const onStartSelect = useCallback((place) => {
        setDetails((d) => ({ ...d, startingPoint: place }));
    }, []);
    const onDestSelect = useCallback((place) => {
        setDetails((d) => ({ ...d, destination: place }));
    }, []);

    const now = new Date();
    const today = new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const validDates = details.startDate >= today && details.endDate > details.startDate;
    const validBudget = Number.isSafeInteger(Number(details.budget)) && Number(details.budget) > 0;
    const validRoute = details.startingPoint.trim() && details.destination.trim() &&
        details.startingPoint.trim().toLowerCase() !== details.destination.trim().toLowerCase();

    // If there's already a saved session, redirect to the dashboard
    useEffect(() => {
        if (tripInput) {
            navigate("/travel-planner", { replace: true });
        }
    }, [navigate, tripInput]);

    if (tripInput) return null;

    const inputClass =
        "w-full px-5 py-3.5 rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 " +
        "placeholder:text-gray-400 outline-none focus:ring-2 focus:ring-[#FF5A1F]/40 focus:border-[#FF5A1F] transition-all text-sm";

    /* ─── Handlers ─── */
    function handleSubmit() {
        setTripInput(details);
        navigate("/travel-planner");
    }

    return (
        <div className="w-full max-w-xl mx-auto">
            {step === 0 && !details.startingPoint && gemini === false && (
                <p className="mb-4 text-center text-sm">
                    <a className="underline underline-offset-4" href="/travebuddy-demo.mp4" target="_blank" rel="noopener noreferrer">
                        Watch the Gemini Live voice demo
                    </a>
                </p>
            )}
            {step === 0 && !details.startingPoint && gemini && (
                <div className="mb-5">
                    <button type="button" onClick={() => conversation.current.open(today)}
                        className="w-full rounded-2xl bg-orange-700 py-3.5 text-white font-semibold hover:bg-orange-800">
                        Start hands-free with Gemini Live
                    </button>
                    <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
                        Speak naturally and interrupt anytime. Google receives audio and trip details. Use sample data. Say “plan my trip” to submit or “stop” to end the call.
                    </p>
                </div>
            )}
            {/* ── Step 0: Starting Point ── */}
            <div className={`tp-field-enter relative z-[5] ${step >= 0 ? "tp-field-visible" : ""}`}>
                <PlacesInput
                    placeholder="Search city…"
                    value={details.startingPoint}
                    onSelect={onStartSelect}
                    autoFocus
                />
                {step === 0 && (
                    <NextButton onClick={() => setStep(1)} disabled={!details.startingPoint.trim()} />
                )}
            </div>

            {/* ── Step 1: Destination ── */}
            {step >= 1 && (
                <div className="tp-field-enter tp-field-visible mt-8 relative z-[4]">
                    <PlacesInput
                        placeholder="Search destination…"
                        value={details.destination}
                        onSelect={onDestSelect}
                        autoFocus
                    />
                    {step === 1 && (
                        <NextButton onClick={() => setStep(2)} disabled={!validRoute} />
                    )}
                </div>
            )}

            {/* ── Step 2: Dates ── */}
            {step >= 2 && (
                <div className="tp-field-enter tp-field-visible mt-8 relative z-[3]">
                    <div className="grid grid-cols-2 gap-4">
                        <div>
                            <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block font-medium">
                                Start date
                            </label>
                            <input
                                type="date"
                                className={inputClass}
                                min={today}
                                value={details.startDate}
                                onChange={(e) => setDetails((d) => ({ ...d, startDate: e.target.value }))}
                            />
                        </div>
                        <div>
                            <label className="text-xs text-gray-500 dark:text-gray-400 mb-1 block font-medium">
                                End date
                            </label>
                            <input
                                type="date"
                                className={inputClass}
                                min={details.startDate || today}
                                value={details.endDate}
                                onChange={(e) => setDetails((d) => ({ ...d, endDate: e.target.value }))}
                            />
                        </div>
                    </div>
                    {details.startDate && details.endDate && !validDates && (
                        <p role="alert">Choose a start date of today or later and an end date after it.</p>
                    )}
                    {step === 2 && (
                        <NextButton
                            onClick={() => setStep(3)}
                            disabled={!validDates}
                        />
                    )}
                </div>
            )}

            {/* ── Step 3: Travellers ── */}
            {step >= 3 && (
                <div className="tp-field-enter tp-field-visible mt-8 relative z-[2]">
                    <div className="flex flex-col gap-4">
                        {/* Adults */}
                        <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 rounded-xl px-5 py-3">
                            <div>
                                <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                                    Adults
                                </p>
                                <p className="text-xs text-gray-400">Age 13+</p>
                            </div>
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setDetails((d) => ({
                                            ...d,
                                            adults: Math.max(1, d.adults - 1),
                                        }))
                                    }
                                    className="w-9 h-9 rounded-full border border-gray-300 dark:border-gray-600 flex items-center justify-center text-lg font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition"
                                >
                                    −
                                </button>
                                <span className="text-lg font-bold w-6 text-center text-gray-800 dark:text-gray-100">
                                    {details.adults}
                                </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setDetails((d) => ({
                                            ...d,
                                            adults: d.adults + 1,
                                        }))
                                    }
                                    className="w-9 h-9 rounded-full border border-gray-300 dark:border-gray-600 flex items-center justify-center text-lg font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition"
                                >
                                    +
                                </button>
                            </div>
                        </div>

                        {/* Children */}
                        <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800/50 rounded-xl px-5 py-3">
                            <div>
                                <p className="text-sm font-semibold text-gray-800 dark:text-gray-200">
                                    Children
                                </p>
                                <p className="text-xs text-gray-400">Age 2–12</p>
                            </div>
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    onClick={() =>
                                        setDetails((d) => ({
                                            ...d,
                                            children: Math.max(0, d.children - 1),
                                        }))
                                    }
                                    className="w-9 h-9 rounded-full border border-gray-300 dark:border-gray-600 flex items-center justify-center text-lg font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition"
                                >
                                    −
                                </button>
                                <span className="text-lg font-bold w-6 text-center text-gray-800 dark:text-gray-100">
                                    {details.children}
                                </span>
                                <button
                                    type="button"
                                    onClick={() =>
                                        setDetails((d) => ({
                                            ...d,
                                            children: d.children + 1,
                                        }))
                                    }
                                    className="w-9 h-9 rounded-full border border-gray-300 dark:border-gray-600 flex items-center justify-center text-lg font-bold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition"
                                >
                                    +
                                </button>
                            </div>
                        </div>
                    </div>

                    {step === 3 && <NextButton onClick={() => setStep(4)} disabled={false} />}
                </div>
            )}

            {/* ── Step 4: Budget & Preferences ── */}
            {step >= 4 && (
                <div className="tp-field-enter tp-field-visible mt-8 relative z-[1]">
                    <div className="flex flex-col gap-4">
                        <div className="relative">
                            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 font-semibold text-sm">
                                ₹
                            </span>
                            <input
                                type="number"
                                className={inputClass + " pl-9"}
                                placeholder="Total Budget e.g. 5000"
                                min="1"
                                value={details.budget}
                                onChange={(e) => setDetails((d) => ({ ...d, budget: e.target.value }))}
                                autoFocus
                            />
                        </div>
                        <div>
                            <p className="text-xs text-gray-500 dark:text-gray-400 mb-2 block font-medium">
                                Booking timing
                            </p>
                            <div className="grid gap-2">
                                {[
                                    {
                                        value: "balanced",
                                        title: "Balanced",
                                        description: "Let TraveBuddy balance savings with booking certainty.",
                                    },
                                    {
                                        value: "postpone",
                                        title: "Postpone as long as possible",
                                        description:
                                            "Wait for better prices and book only near the deadline or if prices may rise.",
                                    },
                                    {
                                        value: "early",
                                        title: "Book early",
                                        description: "Prefer locking a good complete itinerary sooner.",
                                    },
                                ].map((option) => (
                                    <button
                                        key={option.value}
                                        type="button"
                                        onClick={() =>
                                            setDetails((d) => ({
                                                ...d,
                                                bookingTiming: option.value,
                                            }))
                                        }
                                        className={`text-left rounded-xl border px-4 py-3 transition-all ${
                                            details.bookingTiming === option.value
                                                ? "border-[#FF5A1F] bg-[#FFF5F0] dark:bg-[#FF5A1F]/10"
                                                : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 hover:border-[#FF5A1F]/60"
                                        }`}
                                    >
                                        <span className="block text-sm font-semibold text-gray-900 dark:text-gray-100">
                                            {option.title}
                                        </span>
                                        <span className="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                                            {option.description}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="relative">
                            <textarea
                                className={inputClass + " resize-none h-24"}
                                placeholder="Any other preferences? (e.g. Vegetarian food only, wheelchair accessible)"
                                value={details.preferences}
                                onChange={(e) => setDetails((d) => ({ ...d, preferences: e.target.value }))}
                            />
                        </div>
                    </div>

                    {!validRoute && <p role="alert">Choose two different cities.</p>}
                    {details.budget && !validBudget && <p role="alert">Enter a positive budget in whole rupees.</p>}
                    <p className="mt-4 text-sm">Demo only. Prices are simulated and no tickets are purchased.</p>
                    <button
                        type="button"
                        onClick={handleSubmit}
                        disabled={!validRoute || !validDates || !validBudget}
                        className="mt-6 w-full inline-flex items-center justify-center gap-3 px-8 py-4 rounded-2xl
                                   bg-gradient-to-r from-[#FF5A1F] to-[#FF8C42] text-white font-bold text-base
                                   hover:from-[#e14f1c] hover:to-[#e07a35] disabled:opacity-30 disabled:cursor-not-allowed
                                   transition-all duration-300 shadow-xl shadow-[#FF5A1F]/25 hover:shadow-[#FF5A1F]/40 hover:scale-[1.01]"
                    >
                        <Plane className="w-5 h-5" />
                        Plan My Trip
                    </button>
                </div>
            )}

            {/* ── Progress dots ── */}
            <div className="flex items-center justify-center gap-2 mt-10">
                {[0, 1, 2, 3, 4].map((s) => (
                    <div
                        key={s}
                        className={`h-2 rounded-full transition-all duration-300 ${
                            s <= step ? "w-6 bg-[#FF5A1F]" : "w-2 bg-gray-200 dark:bg-gray-700"
                        }`}
                    />
                ))}
            </div>
        </div>
    );
}
