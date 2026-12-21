import { parseAnswer, budgetAmount, spokenReply } from "./speechText.js";

const questions = {
    route: "Where are you travelling from and to? For example, Ranchi to Puri.",
    startDate: "When will you leave? You can say tomorrow, or a date like January fifteenth.",
    endDate: "When does the trip end? You can say two days later.",
    party: "How many adults and children? For example, one adult.",
    budget: "What’s your total budget in rupees?",
    preferences: "Any preferences? For example, flight only, or say none.",
};
const fields = Object.keys(questions);
const formatDate = iso => new Date(iso + "T12:00:00").toLocaleDateString("en-IN", { dateStyle: "long" });
const clean = text => text.toLowerCase().trim().replace(/[.!?]+$/, "").trim();

export function describe(d) {
    return [
        d.startingPoint && d.startingPoint + " to " + d.destination,
        d.startDate && formatDate(d.startDate) + (d.endDate ? " to " + formatDate(d.endDate) : ""),
        d.adults && d.adults + (d.adults === 1 ? " adult" : " adults") +
            (d.children ? " and " + d.children + (d.children === 1 ? " child" : " children") : ""),
        d.budget && Number(d.budget).toLocaleString("en-IN") + " rupees",
        d.preferences,
    ].filter(Boolean).join(", ");
}

// Only this state machine can dispatch a trip or a revision. Model tools edit the draft only.
export function createDialogue({ today, showDraft, submit, revise, finish }) {
    let draft = { bookingTiming: "early" };
    let field = "route";
    let phase = "collect";
    let result = "";
    let revision = null;
    let last = "Welcome to TraveBuddy. This is a simulated trip. " + questions.route;
    const say = text => (last = text);

    function update(values) {
        if (phase !== "collect") return "A trip is already in progress. " + last;
        let failed;
        for (const key of fields) {
            if (!Object.hasOwn(values, key)) continue;
            const value = values[key];
            const patch = typeof value === "string" && value.length <= 240 &&
                parseAnswer(key, value, draft, today);
            if (!patch || (key === "endDate" && !draft.startDate)) {
                failed ??= key;
                continue;
            }
            if (key === "startDate" && draft.startDate && patch.startDate !== draft.startDate) {
                delete draft.endDate;
            }
            draft = { ...draft, ...patch };
        }
        showDraft(draft);
        field = failed || fields.find(k => {
            const key = k === "route" ? "destination" : k === "party" ? "adults" : k;
            return draft[key] === undefined;
        });
        if (field) return say((failed ? "I didn’t catch that. " : "") + questions[field]);
        return say(describe(draft) + ". I’ll use Book early for the demo. Say plan my trip, or say change followed by a field.");
    }

    function command(input) {
        const text = clean(input);
        if (/^(?:stop|stop listening|end (?:call|conversation)|goodbye|exit|cancel)$/.test(text)) {
            finish();
            return "";
        }
        if (/^(?:repeat|say that again|please repeat)$/.test(text)) return last;
        if (phase === "waiting") return "I’m still checking the sample inventory.";
        if (phase === "collect" && text === "plan my trip") {
            if (field) return say(questions[field]);
            phase = "waiting";
            submit({ ...draft });
            return say("I’m checking transport and hotels now.");
        }
        if (phase === "revise") {
            if (revision && /^(no|never mind|don't change it)$/.test(text)) {
                revision = null;
                return say("Budget unchanged. Tell me a new budget or say stop.");
            }
            if (revision && text === "apply budget") {
                phase = "waiting";
                const amount = revision;
                revision = null;
                draft = { ...draft, budget: String(amount) };
                showDraft(draft);
                revise("budget " + amount);
                return say("Checking options with your new budget.");
            }
            const amount = budgetAmount(text);
            if (amount) {
                revision = amount;
                return say("Change to " + amount.toLocaleString("en-IN") + " rupees? Say apply budget, or tell me a different amount.");
            }
        }
        return null;
    }

    function receive(message) {
        if (phase !== "waiting") return null;
        const booked = Boolean(message.bookedTripId);
        phase = !booked && /budget/i.test(message.text) ? "revise" : "done";
        if (booked) {
            result = spokenReply(message.text.split(/\n\n(?:_Why now|_Demo mode|On-chain)/)[0])
                .replace(/^Your trip is booked!/, "Your simulated trip is booked!");
            return say(result + ". No tickets were purchased.");
        }
        result = spokenReply(message.text).slice(0, 360);
        return say(result + (/budget/i.test(result) ? " Type a new budget or select Resume voice." : ""));
    }

    function waitForReply() {
        phase = "waiting";
        revision = null;
    }

    return { command, update, receive, waitForReply, summary: () => describe(draft), get phase() { return phase; } };
}
