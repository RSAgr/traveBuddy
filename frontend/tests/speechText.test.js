import test from "node:test";
import assert from "node:assert/strict";
import { budgetAmount, parseAnswer, spokenReply } from "../src/components/travel-planner/voice/speechText.js";

const parse = (field, text) => parseAnswer(field, text, { startDate: "2027-12-31" }, "2027-12-29");

test("rupee amounts in English and Indian number groups", () => {
    assert.equal(budgetAmount("Twenty-five thousand rupees."), 25000);
    assert.equal(budgetAmount("₹1,25,000"), 125000);
    assert.equal(budgetAmount("one lakh twenty five thousand five hundred and ten"), 125510);
    assert.equal(budgetAmount("INR 25,000"), 25000);
    assert.equal(budgetAmount("My budget is 500."), 500);
    for (const input of ["-500", "0", "25.5", "5,5", "10 or 20 thousand", "500 dollars", "5 thousand thousand"]) {
        assert.equal(budgetAmount(input), null, input);
    }
});

test("relative dates and missing years cross New Year in the user's local calendar", () => {
    assert.deepEqual(parse("startDate", "tomorrow."), { startDate: "2027-12-30" });
    assert.deepEqual(parse("endDate", "two days later"), { endDate: "2028-01-02" });
    assert.deepEqual(parse("endDate", "January 2nd"), { endDate: "2028-01-02" });
    assert.deepEqual(parse("endDate", "January twenty-first"), { endDate: "2028-01-21" });
    assert.deepEqual(parse("endDate", "15 Jan"), { endDate: "2028-01-15" });
    assert.deepEqual(parse("endDate", "29th of February 2028"), { endDate: "2028-02-29" });
    for (const date of ["2027-12-31", "2028-02-30", "30 February", "19 Aug 2020", "0 days later", "tomorrow"]) {
        assert.equal(parse("endDate", date), null, date);
    }
    assert.equal(parse("startDate", "28 December 2027"), null);
});

test("routes, traveller counts and optional preferences", () => {
    assert.deepEqual(parse("route", "From New Delhi to Puri."), { startingPoint: "New Delhi", destination: "Puri" });
    assert.equal(parse("route", "Puri to puri"), null);
    assert.deepEqual(parse("party", "two adults and one child"), { adults: 2, children: 1 });
    assert.deepEqual(parse("party", "1 adult, 2 kids"), { adults: 1, children: 2 });
    assert.equal(parse("party", "zero adults and two kids"), null);
    assert.deepEqual(parse("preferences", "none"), { preferences: "" });
});

test("spoken mock booking identifies the simulation and reads rupees", () => {
    assert.equal(spokenReply("**Your trip is booked!** Total: **₹3,877**\n_Demo mode_"), "Your simulated trip is booked! Total: 3,877 rupees. Demo mode");
});
