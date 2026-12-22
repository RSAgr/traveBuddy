import { test } from "node:test";
import assert from "node:assert/strict";
import { createResultPlayer } from "../src/components/travel-planner/voice/resultPlayer.js";

function fixture(t) {
    const sockets = [], states = [], nodes = [];
    let microphoneRequests = 0;
    const mocks = {
        location: { protocol: "http:", host: "127.0.0.1:18348" },
        navigator: { mediaDevices: { getUserMedia() { microphoneRequests++; throw Error("unexpected mic"); } } },
        WebSocket: class {
            constructor(url) { this.url = url; sockets.push(this); }
            send(raw) { this.sent = JSON.parse(raw); }
            close() { this.closed = true; this.onclose?.(); }
            emit(data) { this.onmessage({ data: data instanceof ArrayBuffer ? data : JSON.stringify(data) }); }
        },
    };
    for (const [name, value] of Object.entries(mocks)) {
        const old = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { value, configurable: true });
        t.after(() => old ? Object.defineProperty(globalThis, name, old) : Reflect.deleteProperty(globalThis, name));
    }
    const context = {
        currentTime: 0,
        async resume() {}, async close() {},
        createBuffer(channels, count, sampleRate) {
            assert.equal(channels, 1);
            assert.equal(sampleRate, 24000);
            return { duration: count / sampleRate, getChannelData: () => new Float32Array(count) };
        },
        createBufferSource() {
            const node = { connect() {}, start() {}, disconnect() {}, stop() { this.stopped = true; } };
            nodes.push(node);
            return node;
        },
    };
    const player = createResultPlayer(context, state => states.push(state));
    t.after(() => { player.close(); assert.equal(microphoneRequests, 0); });
    return { player, sockets, nodes, states };
}

test("a result starts a playback-only connection and finishes after all audio drains", async t => {
    const { player, sockets, nodes, states } = fixture(t);
    assert.equal(sockets.length, 0);
    player.play("Total 12,000 rupees.");
    await Promise.resolve();
    assert.match(sockets[0].url, /gemini\?mode=readout$/);
    sockets[0].emit({ type: "ready" });
    assert.equal(sockets[0].sent.type, "planner");
    assert.match(sockets[0].sent.text, /12,000 rupees/);
    sockets[0].emit(new ArrayBuffer(200));
    sockets[0].emit(new ArrayBuffer(200));
    sockets[0].emit({ type: "turn", turnComplete: true });
    assert(sockets[0].closed);
    nodes[0].onended();
    assert.equal(states.at(-1), "speaking");
    nodes[1].onended();
    assert.deepEqual(states, ["loading", "speaking", "done"]);
});

test("cancelling before or during playback ignores stale audio and permits replay", async t => {
    const { player, sockets, nodes, states } = fixture(t);
    player.play("cancel");
    player.stop();
    await Promise.resolve();
    assert.equal(sockets.length, 0);
    player.play("play");
    await Promise.resolve();
    sockets[0].emit(new ArrayBuffer(80));
    player.stop();
    sockets[0].emit(new ArrayBuffer(80));
    assert(nodes[0].stopped);
    assert.equal(nodes.length, 1);
    player.play("again");
    await Promise.resolve();
    sockets[1].emit({ type: "error", code: "quota" });
    assert.equal(states.at(-1), "unavailable");
    assert(sockets[1].closed);
});
