import { endVoiceSocket, voiceSocketUrl } from "./endpoint.js";

// Only plays server audio. This path never acquires a microphone or accepts tools.
export function createResultPlayer(context, onState) {
    let socket, timer, next = 0, generation = 0;
    let complete = false;
    let received = false;
    const nodes = new Set();

    function disconnect() {
        const old = socket;
        socket = null;
        endVoiceSocket(old);
    }

    function stop() {
        generation++;
        clearTimeout(timer);
        disconnect();
        for (const node of nodes) {
            node.onended = null;
            node.stop();
            node.disconnect();
        }
        nodes.clear();
        next = 0;
    }

    function fail() {
        stop();
        onState("unavailable");
    }

    function drained() {
        if (!complete || nodes.size) return;
        clearTimeout(timer);
        onState(received ? "done" : "unavailable");
    }

    function enqueue(packet) {
        if (!packet.byteLength || packet.byteLength % 2) return;
        const pcm = new Int16Array(packet);
        const buffer = context.createBuffer(1, pcm.length, 24000);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.connect(context.destination);
        node.onended = () => {
            nodes.delete(node);
            node.disconnect();
            drained();
        };
        next = Math.max(context.currentTime + 0.025, next);
        node.start(next);
        next += buffer.duration;
        nodes.add(node);
        if (!received) onState("speaking");
        received = true;
    }

    function connect(text, attempt = 0) {
        let ws;
        try {
            ws = new WebSocket(voiceSocketUrl() + "?mode=readout");
            socket = ws;
            ws.binaryType = "arraybuffer";
        } catch {
            fail();
            return;
        }
        ws.onerror = ws.onclose = () => { if (ws === socket) fail(); };
        ws.onmessage = ({ data }) => {
            if (ws !== socket) return;
            try {
                if (data instanceof ArrayBuffer) return enqueue(data);
                const message = JSON.parse(data);
                if (message.type === "ready") {
                    ws.send(JSON.stringify({
                        type: "planner",
                        text: "A simulated trip search just finished. The microphone is off. Read only the following result aloud in English. Use the exact prices. Do not greet, call tools or start a conversation. " + text,
                    }));
                } else if (message.code === "busy" && !received && attempt < 3) {
                    // The original socket can still be closing on very fast searches.
                    disconnect();
                    clearTimeout(timer);
                    timer = setTimeout(() => connect(text, attempt + 1), 500 * (attempt + 1));
                } else if (message.type === "error" || message.type === "tools") {
                    fail();
                } else if (message.turnComplete && received) {
                    complete = true;
                    disconnect();
                    drained();
                }
            } catch {
                fail();
            }
        };
        timer = setTimeout(fail, 60000);
    }

    function play(text) {
        stop();
        const id = generation;
        complete = received = false;
        onState("loading");
        timer = setTimeout(fail, 8000);
        context.resume().then(() => {
            if (id !== generation) return;
            clearTimeout(timer);
            connect(text);
        }).catch(() => { if (id === generation) fail(); });
    }

    return { play, stop, close() { stop(); context.close().catch(() => {}); } };
}
