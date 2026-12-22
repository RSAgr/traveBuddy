import { test } from "node:test";
import assert from "node:assert/strict";
import { startGeminiCall } from "../src/components/travel-planner/voice/geminiCall.js";
import { createDialogue } from "../src/components/travel-planner/voice/dialogue.js";
import { voiceSocketUrl } from "../src/components/travel-planner/voice/endpoint.js";

test("voice supports the HTTPS proxy and a separate API host", () => {
    const page = { protocol: "https:", host: "site.example" };
    assert.equal(voiceSocketUrl("/api", page), "wss://site.example/api/voice/gemini");
    assert.equal(voiceSocketUrl("https://api.example", page), "wss://api.example/voice/gemini");
});

test("a fresh call retries brief server contention, respects cancellation and stops after two retries", async t => {
    t.mock.timers.enable({ apis: ["setTimeout"] });
    const sockets = [], errors = [];
    const mocks = {
        location: { protocol: "https:", host: "site.example" },
        WebSocket: class {
            constructor() { sockets.push(this); }
            close() { this.onclose(); }
        },
        AudioContext: class {
            constructor() { this.audioWorklet = { addModule: async () => {} }; }
            async resume() {}
            async close() {}
        },
    };
    for (const [key, value] of Object.entries(mocks)) {
        const prior = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { value, configurable: true });
        t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : Reflect.deleteProperty(globalThis, key));
    }
    const start = () => startGeminiCall({ status() {}, finish: reason => { errors.push(reason); call.close(); } });
    const busy = () => sockets.at(-1).onmessage({ data: JSON.stringify({ type: "error", code: "busy" }) });
    let call = start();
    await call.start();
    busy();
    call.close();
    t.mock.timers.tick(3000);
    assert.equal(sockets.length, 1);
    call = start();
    await call.start();
    busy();
    t.mock.timers.tick(750);
    assert.equal(sockets.length, 3);
    sockets[1].onclose();
    busy();
    t.mock.timers.tick(1500);
    assert.equal(sockets.length, 4);
    assert.deepEqual(errors, []);
    busy();
    assert.equal(errors.length, 1);
    assert.match(errors[0], /busy/);
    t.mock.timers.tick(35000);
    assert.equal(sockets.length, 4);
});

test("Gemini waits for authorization, streams audio, handles interruption and submits once", async t => {
    let ws, capture, micRequested = 0, stopped = 0, interrupted = 0, closed = false;
    const sent = [], trips = [], errors = [];
    const mocks = {
        location: { protocol: "http:", host: "127.0.0.1:18348" },
        WebSocket: class {
            constructor(url) {
                assert.equal(url, "ws://127.0.0.1:18348/voice/gemini");
                ws = this;
                this.readyState = 1;
                this.bufferedAmount = 0;
            }
            send(data) { sent.push(typeof data === "string" ? JSON.parse(data) : data); }
            close() { closed = true; }
        },
        navigator: { mediaDevices: { getUserMedia: async () => {
            micRequested++;
            return { getTracks: () => [{ stop: () => stopped++ }] };
        } } },
        AudioWorkletNode: class {
            constructor() { this.port = { close() {} }; capture = this; }
            disconnect() {}
        },
        AudioContext: class {
            constructor() { this.audioWorklet = { addModule: async () => {} }; this.currentTime = 0; }
            async resume() {}
            async close() {}
            createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
            createBuffer(_, size, rate) { return { getChannelData: () => new Float32Array(size), duration: size / rate }; }
            createBufferSource() { return { connect() {}, start() {}, stop: () => interrupted++, disconnect() {} }; }
        },
    };
    for (const [key, value] of Object.entries(mocks)) {
        const prior = Object.getOwnPropertyDescriptor(globalThis, key);
        Object.defineProperty(globalThis, key, { value, configurable: true });
        t.after(() => prior ? Object.defineProperty(globalThis, key, prior) : Reflect.deleteProperty(globalThis, key));
    }
    const emit = msg => ws.onmessage({ data: JSON.stringify(msg) });
    const finish = reason => { errors.push(reason); call.close(); };
    const dialogue = createDialogue({
        today: "2027-01-01", showDraft() {}, submit: data => trips.push(data), revise() {}, finish,
    });
    const start = () => startGeminiCall({ dialogue, status() {}, assistant() {}, user() {}, finish });
    let call = start();
    t.after(() => call.close());
    await call.start();
    emit({ type: "error", code: "key" });
    assert.match(errors[0], /Gemini key/);
    assert.equal(micRequested, 0);
    call = start();
    await call.start();
    closed = false;
    emit({ type: "ready" });
    await Promise.resolve();
    capture.port.onmessage({ data: new ArrayBuffer(1600) });
    assert.equal(sent[0].type, "start");
    assert.equal(sent[1].byteLength, 1600);
    ws.onmessage({ data: new ArrayBuffer(100) });
    emit({ type: "turn", interrupted: true });
    assert.equal(interrupted, 1);
    const tool = { type: "tools", calls: [{ id: "c1", name: "update_trip", args: {
        route: "Ranchi to Puri", startDate: "tomorrow", endDate: "two days later",
        party: "one adult", budget: "25000", preferences: "none",
    } }] };
    emit(tool);
    emit(tool);
    assert.equal(sent.filter(m => m.type === "results").length, 1);
    emit({ type: "turn", inputTranscription: { text: "Plan my trip" } });
    assert.equal(trips.length, 0);
    emit({ type: "turn", inputTranscription: { text: " later" }, turnComplete: true });
    assert.equal(trips.length, 0);
    emit({ type: "turn", inputTranscription: { text: "Plan my " } });
    emit({ type: "turn", inputTranscription: { text: "trip." }, turnComplete: true });
    assert.equal(trips.length, 1);
    assert.equal(trips[0].destination, "Puri");
    call.announce("Sample result");
    assert.equal(sent.at(-1).type, "planner");
    emit({ type: "turn", inputTranscription: { text: "Stop." }, turnComplete: true });
    assert.equal(stopped, 1);
    assert.equal(sent.at(-1).type, "end");
    assert(closed);
});
