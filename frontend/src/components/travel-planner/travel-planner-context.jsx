import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { emptyPlanState } from "./plan-types";

const Ctx = createContext(null);

export function useTravelPlanner() {
    return useContext(Ctx);
}

export function TravelPlannerProvider({ children }) {
    const [ready, setReady] = useState(false);
    const [tripId, setTripId] = useState(null);

    const [tripInput, setTripInput] = useState(null);
    const [plan, setPlan] = useState(emptyPlanState());
    const [messages, setMessages] = useState([]);

    const addMessage = useCallback((msg) => {
        setMessages((prev) => [...prev, msg]);
    }, []);

    const saveSession = useCallback(() => {
        if (!tripInput) return;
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
        localStorage.removeItem("explorify_trip_session");
        setTripId(null);
        setTripInput(null);
        setPlan(emptyPlanState());
        setMessages([]);
    }, []);

    useEffect(() => {
        // Hydrate from localStorage
        const saved = localStorage.getItem("explorify_trip_session");
        if (saved) {
            try {
                const data = JSON.parse(saved);
                setTripId(data.tripId || null);
                setTripInput(data.tripInput);
                setPlan(data.plan);
                setMessages(data.messages);
            } catch (err) {
                console.error("Failed to parse saved session", err);
            }
        }
        setReady(true);
    }, []);

    return (
        <Ctx.Provider
            value={{
                ready,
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
            }}
        >
            {children}
        </Ctx.Provider>
    );
}
