import { endVoiceSocket, voiceSocketUrl } from "./endpoint.js";

const errors = {
    key: "Google couldn’t authorize the Gemini key. Use the trip form for now.",
    setup: "Gemini rejected the key or model. Check Gemini Live access in AI Studio or use the form.",
    quota: "Gemini’s usage limit was reached. Use the form to continue.",
    busy: "Voice is busy. Try again shortly or use the form.",
    timeout: "The three-minute voice session ended.",
    provider: "Gemini Live couldn’t connect. Try again or use the form.",
    mic: "Audio capture stopped. Check the selected microphone and try again.",
    playback: "This browser couldn’t start live audio playback. Open the preview in Chrome and try again.",
    NotAllowedError: "Microphone access was denied. Check site permissions and operating system microphone access.",
    NotFoundError: "No input device was found. Connect a microphone and try again.",
    NotReadableError: "The microphone couldn’t start. Check whether another app is using it.",
};

export function startGeminiCall({ dialogue, assistant, user, status, finish, level, resume }) {
    let socket, context, stream, capture, source, timer, retryTimer;
    let retries = 0;
    let closed = false;
    let ready = false;
    let input = "";
    let output = "";
    let next = 0;
    const playing = new Set();
    const handled = new Set();
    const send = data => {
        if (!closed && socket?.readyState === 1) socket.send(JSON.stringify(data));
    };
    const fail = code => { if (!closed) finish(errors[code] || errors.provider); };
    function clearAudio() {
        for (const node of playing) {
            node.onended = null;
            node.stop();
            node.disconnect();
        }
        playing.clear();
        next = 0;
    }
    function play(data) {
        if (!data.byteLength || data.byteLength % 2) return;
        const pcm = new Int16Array(data);
        const buffer = context.createBuffer(1, pcm.length, 24000);
        const samples = buffer.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) samples[i] = pcm[i] / 32768;
        const node = context.createBufferSource();
        node.buffer = buffer;
        node.connect(context.destination);
        next = Math.max(context.currentTime + 0.015, next);
        node.start(next);
        next += buffer.duration;
        playing.add(node);
        status("Speaking · interrupt anytime");
        node.onended = () => {
            playing.delete(node);
            node.disconnect();
            if (!closed && !playing.size) status("Listening");
        };
    }

    function announce(text) {
        if (!text || closed) return;
        assistant(text);
        send({ type: "planner", text });
    }

    // Input transcripts can arrive as fragments. Wait for a response boundary
    // before matching an exact confirmation so partial speech cannot submit.
    function completeInput() {
        const transcript = input.trim();
        input = "";
        if (!transcript) return;
        user(transcript);
        const reply = dialogue.command(transcript);
        if (reply && dialogue.phase !== "waiting") announce(reply);
    }

    async function captureAudio() {
        status("Waiting for microphone");
        const media = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false,
        });
        if (closed) return media.getTracks().forEach(track => track.stop());
        stream = media;
        for (const track of media.getTracks()) track.onended = () => fail("mic");
        source = context.createMediaStreamSource(media);
        capture = new AudioWorkletNode(context, "voice-capture", { numberOfOutputs: 0 });
        let packet = 0;
        capture.port.onmessage = ({ data }) => {
            if (closed || socket.readyState !== 1) return;
            if (level && ++packet % 3 === 0) {
                let peak = 0;
                for (const sample of new Int16Array(data)) peak = Math.max(peak, Math.abs(sample));
                level(Math.min(1, peak / 8000));
            }
            if (socket.bufferedAmount < 64000) socket.send(data);
        };
        capture.onprocessorerror = () => fail("mic");
        source.connect(capture);
        clearTimeout(timer);
        status("Listening");
        if (resume) send({ type: "planner", text: resume });
        else send({ type: "start" });
    }

    function receive({ data }) {
        if (closed) return;
        if (data instanceof ArrayBuffer) {
            completeInput();
            if (!closed) play(data);
            return;
        }
        const event = JSON.parse(data);
        // The preceding call or readout may still be releasing the server's
        // single voice slot. Retry only before a microphone has been requested.
        if (event.type === "error" && event.code === "busy" && !ready && retries < 2) {
            const previous = socket;
            socket = null;
            previous.close();
            retryTimer = setTimeout(connect, 750 * ++retries);
            return;
        }
        if (event.type === "error") return fail(event.code);
        if (event.type === "ready" && !ready) {
            ready = true;
            captureAudio().catch(error => fail(Object.hasOwn(errors, error.name) ? error.name : "mic"));
        }
        if (event.type === "cancel") for (const id of event.ids) handled.add(id);
        if (event.type === "tools") {
            completeInput();
            if (closed) return;
            const items = [];
            for (const call of event.calls) {
                if (handled.has(call.id)) continue;
                handled.add(call.id);
                if (call.name !== "update_trip" || !call.args || typeof call.args !== "object") continue;
                const next = dialogue.update(call.args);
                items.push({ id: call.id, response: { draft: dialogue.summary(), next, phase: dialogue.phase } });
            }
            if (items.length) send({ type: "results", items });
        }
        if (event.type !== "turn") return;
        if (event.interrupted) {
            clearAudio();
            output = "";
            status("Listening");
        }
        if (event.inputTranscription?.text) {
            input += event.inputTranscription.text;
            user(input.trim());
        }
        if (event.outputTranscription?.text) {
            completeInput();
            if (closed) return;
            output += event.outputTranscription.text;
            assistant(output);
        }
        if (event.turnComplete) {
            if (!event.interrupted) completeInput();
            output = "";
            if (!closed && !playing.size) status("Listening");
        }
    }

    function connect() {
        if (closed) return;
        try {
            const ws = new WebSocket(voiceSocketUrl());
            socket = ws;
            ws.binaryType = "arraybuffer";
            ws.onmessage = event => {
                if (ws !== socket) return;
                try { receive(event); } catch { fail("provider"); }
            };
            ws.onerror = ws.onclose = () => { if (ws === socket) fail("provider"); };
        } catch {
            fail("provider");
        }
    }

    async function start() {
        status("Connecting to Gemini");
        timer = setTimeout(() => fail(ready ? "mic" : "provider"), 35000);
        try {
            context = new AudioContext();
            await Promise.all([context.resume(), context.audioWorklet.addModule("/voice-capture.js")]);
            connect();
        } catch {
            fail("playback");
        }
    }

    function disconnect() {
        closed = true;
        clearTimeout(timer);
        clearTimeout(retryTimer);
        stream?.getTracks().forEach(track => track.stop());
        source?.disconnect();
        if (capture) capture.port.onmessage = null;
        capture?.port.close();
        capture?.disconnect();
        clearAudio();
        if (ready) endVoiceSocket(socket);
        else socket?.close();
    }

    return {
        start, announce,
        releaseMic() {
            // Transfer only the user-activated audio output to the result player.
            disconnect();
            return context;
        },
        close() {
            if (closed) return;
            disconnect();
            context?.close().catch(() => {});
        },
    };
}
