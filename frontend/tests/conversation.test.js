import test from "node:test";
import assert from "node:assert/strict";
import { createDialogue } from "../src/components/travel-planner/voice/dialogue.js";

function scenario() {
    const submitted = [], updates = [];
    let ended = false;
    const dialogue = createDialogue({
        today: "2027-12-30", showDraft() {}, submit: trip => submitted.push(trip),
        revise: text => updates.push(text), finish: () => { ended = true; },
    });
    return { dialogue, submitted, updates, ended: () => ended };
}
const draft = { route: "Ranchi to Puri", startDate: "tomorrow", endDate: "two days later",
    party: "one adult", budget: "500", preferences: "none" };

test("multi-field answers, corrections, repeat and explicit voice confirmation", () => {
    const { dialogue: d, submitted } = scenario();
    assert.match(d.update({ route: draft.route, startDate: draft.startDate, endDate: draft.endDate }), /adults/);
    const summary = d.update({ party: "one adult", budget: "25000", preferences: "Flight only" });
    assert.equal(d.command("repeat"), summary);
    assert.match(d.update({ budget: "10000" }), /10,000/);
    d.update({ startDate: "January 4" });
    d.command("plan my trip");
    assert.equal(submitted.length, 0);
    d.update({ endDate: "three days later" });
    d.command("yes");
    d.command("don't plan my trip");
    assert.equal(submitted.length, 0);
    d.command("Plan my trip.");
    d.command("Plan my trip.");
    assert.equal(submitted.length, 1);
    assert.equal(submitted[0].endDate, "2028-01-07");
    assert.equal(submitted[0].budget, "10000");
});

test("a tool cannot submit, approve, override session settings or trigger a second revision", () => {
    const { dialogue: d, submitted, updates, ended } = scenario();
    d.update({ ...draft, bookingTiming: "postpone", approved: true, submit: true });
    assert.equal(submitted.length, 0);
    d.command("plan my trip");
    assert.equal(submitted[0].bookingTiming, "early");
    assert(!("approved" in submitted[0]));
    d.receive({ text: "Above your budget" });
    d.command("change budget to 5000");
    d.command("no");
    d.command("apply budget");
    assert.deepEqual(updates, []);
    d.command("change budget to twenty thousand");
    d.command("apply budget");
    d.command("apply budget");
    assert.deepEqual(updates, ["budget 20000"]);
    assert.match(d.summary(), /20,000/);
    d.receive({ text: "Your trip is booked!", bookedTripId: "demo" });
    assert.match(d.command("repeat"), /simulated/);
    d.command("stop");
    assert(ended());
});
