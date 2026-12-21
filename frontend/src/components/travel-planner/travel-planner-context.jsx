import { useState, useCallback, useRef } from "react";
import { TravelPlannerContext as Ctx } from "./useTravelPlanner";
import { emptyPlanState } from "./plan-types";

function readSession() {
    try {
        const data = JSON.parse(localStorage.getItem("explorify_trip_session"));
        if (typeof data?.tripId === "string" && data.tripId && data.tripInput &&
            Array.isArray(data.messages) && data.messages.every(m => typeof m?.text === "string") &&
            data.plan?.outbound && Array.isArray(data.plan.hotels)) return data;
    } catch {
        // Storage can be blocked or contain an incomplete earlier session.
    }
    return {};
}

export function TravelPlannerProvider({ children }) {
    const [saved] = useState(readSession);
    const [tripId, setTripId] = useState(saved.tripId ?? null);
    const [tripInput, setTripInput] = useState(saved.tripInput ?? null);
    const [plan, setPlan] = useState(saved.plan ?? emptyPlanState);
    const [messages, setMessages] = useState(saved.messages ?? []);
    // Session controls deliberately stay out of persisted trip data.
    const conversation = useRef(null);
    const reviseByVoice = useRef(null);

    const addMessage = useCallback((msg) => {
        setMessages((prev) => [...prev, msg]);
    }, []);

    const saveSession = useCallback(() => {
        if (!tripInput || !tripId) return;
        try {
            localStorage.setItem(
                "explorify_trip_session",
                JSON.stringify({
                    tripId,
                    tripInput,
                    plan,
                    messages,
                }),
            );
        } catch (e) {
            console.error("Failed to save session", e);
        }
    }, [tripId, tripInput, plan, messages]);

    const resetSession = useCallback(() => {
        try {
            localStorage.removeItem("explorify_trip_session");
        } catch {
            // Continue in memory when storage is disabled.
        }
        setTripId(null);
        setTripInput(null);
        setPlan(emptyPlanState());
        setMessages([]);
    }, []);

    return (
        <Ctx.Provider
            value={{
                tripId,
                setTripId,
                tripInput,
                setTripInput,
                plan,
                setPlan,
                messages,
                addMessage,
                saveSession,
                resetSession,
                conversation,
                reviseByVoice,
            }}
        >
            {children}
        </Ctx.Provider>
    );
}
