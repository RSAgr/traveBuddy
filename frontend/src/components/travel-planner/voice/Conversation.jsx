import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AudioLines, Mic, MicOff, PhoneOff } from "lucide-react";
import { useTravelPlanner } from "../useTravelPlanner";
import { createDialogue, describe } from "./dialogue";
import { startGeminiCall } from "./geminiCall";
import { createResultPlayer } from "./resultPlayer";

const notices = {
    waiting: "Searching. I’ll read the result aloud when it’s ready.",
    muted: "Searching. Result audio is off.",
    loading: "Preparing spoken result…",
    speaking: "Reading the result aloud",
    done: "Your result is ready.",
    unavailable: "Audio couldn’t play. Your result is in the chat.",
};

const action = "rounded-full border border-slate-500 px-3 py-2 text-xs font-medium text-white hover:bg-slate-700";

// Keep one audio session mounted while the details page changes to the trip dashboard.
export default function Conversation() {
    const { conversation, reviseByVoice, setTripInput, messages } = useTravelPlanner();
    const navigate = useNavigate();
    const modal = useRef(null);
    const live = useRef(null);
    const [status, setStatus] = useState("");
    const [prompt, setPrompt] = useState("");
    const [heard, setHeard] = useState("");
    const [summary, setSummary] = useState("");
    const [error, setError] = useState("");
    const [level, setLevel] = useState(0);
    const [notice, setNotice] = useState(null);

    function finish(reason = "") {
        const session = live.current;
        live.current = null;
        session?.audio?.close();
        session?.reader?.close();
        setNotice(null);
        setError(reason);
        setStatus("");
        if (!reason && modal.current?.open) modal.current.close();
    }

    useEffect(() => {
        // Leaving the tab ends a live mic session. Result-only playback can
        // continue in the background without ever reacquiring the microphone.
        const hide = () => { if (document.hidden && live.current?.audio) finish(); };
        const leave = () => finish();
        document.addEventListener("visibilitychange", hide);
        window.addEventListener("pagehide", leave);
        window.addEventListener("popstate", leave);
        return () => {
            document.removeEventListener("visibilitychange", hide);
            window.removeEventListener("pagehide", leave);
            window.removeEventListener("popstate", leave);
            live.current?.audio?.close();
            live.current?.reader?.close();
            live.current = null;
        };
    }, []);

    useEffect(() => {
        const current = live.current;
        const latest = messages.at(-1);
        if (!current || latest?.role !== "assistant") return;
        const text = current.dialogue.receive(latest);
        if (!text) return;
        if (!current.reader) return current.audio?.announce(text);
        current.result = text;
        if (current.muted) current.notify("done");
        else current.reader.play(text);
    }, [messages]);

    function waitInBackground() {
        const session = live.current;
        if (!session?.audio?.releaseMic) return;
        const context = session.audio.releaseMic();
        session.audio = null;
        session.result = "";
        modal.current?.close();
        session.notify = state => {
            if (live.current === session) setNotice({ state, revise: session.dialogue.phase === "revise" });
        };
        session.reader = createResultPlayer(context, session.notify);
        session.notify(session.muted ? "muted" : "waiting");
    }

    function launch(session, resume) {
        setLevel(0);
        setPrompt("");
        setHeard("");
        setError("");
        setNotice(null);
        if (!modal.current.open) modal.current.showModal();
        session.audio = startGeminiCall({
            dialogue: session.dialogue, status: setStatus, assistant: setPrompt,
            user: setHeard, finish, level: setLevel, resume,
        });
        session.audio.start();
    }

    function resumeVoice() {
        const session = live.current;
        if (!session?.reader || session.dialogue.phase !== "revise") return;
        session.reader.close();
        session.reader = null;
        session.muted = false;
        launch(session, "A trip has already been submitted. Ask for a revised budget in rupees. " +
            "Wait for the app to ask for the words apply budget. Trip: " + session.dialogue.summary());
    }

    function toggleAudio() {
        const session = live.current;
        if (!session?.reader) return;
        if (!session.result) {
            session.muted = !session.muted;
            session.notify(session.muted ? "muted" : "waiting");
        } else if (notice.state === "speaking" || notice.state === "loading") {
            session.reader.stop();
            session.notify("done");
        } else {
            session.reader.play(session.result);
        }
    }

    useImperativeHandle(conversation, () => ({
        end: () => finish(),
        waitForTypedReply() {
            const session = live.current;
            if (!session?.reader) return;
            session.reader.stop();
            session.result = "";
            session.dialogue.waitForReply();
            session.notify(session.muted ? "muted" : "waiting");
        },
        open(today) {
            if (live.current) return;
            setSummary("");
            const dialogue = createDialogue({
                today, finish,
                showDraft: value => setSummary(describe(value)),
                submit: value => {
                    waitInBackground();
                    setTripInput(value);
                    navigate("/travel-planner");
                },
                revise: text => {
                    if (!reviseByVoice.current) return finish("The planner is unavailable. Please return to the trip page.");
                    waitInBackground();
                    reviseByVoice.current(text);
                },
            });
            live.current = { dialogue, muted: false };
            launch(live.current);
        },
    }));

    return (<>
        {notice && (
            <aside className="sticky top-0 z-30 bg-slate-950 text-white" aria-label="Voice results">
                <div className="mx-auto flex max-w-7xl items-center justify-between flex-wrap gap-3 px-5 py-3">
                    <div className="flex items-center gap-3 text-sm" role="status">
                        <MicOff className="shrink-0 text-orange-300" size={18} />
                        <span><strong className="text-orange-300">Mic off</strong> · {notices[notice.state]}</span>
                    </div>
                    <div className="flex gap-2 flex-wrap">
                        <button type="button" className={action} onClick={toggleAudio}>
                            {notice.state === "waiting" ? "Mute result" : notice.state === "muted" ? "Unmute result" :
                                ["loading", "speaking"].includes(notice.state) ? "Stop audio" : "Play result"}
                        </button>
                        {notice.revise && <button type="button" className={action} onClick={resumeVoice}>Resume voice</button>}
                        <button type="button" className={action} onClick={() => finish()}>Dismiss</button>
                    </div>
                </div>
            </aside>
        )}
        <dialog ref={modal} aria-labelledby="conversation-title" onCancel={() => finish()}
            className="m-auto w-[min(92vw,30rem)] max-h-[90dvh] overflow-y-auto rounded-3xl bg-slate-950 text-white shadow-2xl backdrop:bg-slate-950/70 backdrop:backdrop-blur-sm">
            <div className="p-6 sm:p-8 text-center space-y-5">
                <h2 id="conversation-title" className="font-semibold text-sm text-orange-300">
                    TraveBuddy · Gemini Live · Demo
                </h2>
                {!error && <>
                    <div className="flex justify-center">
                        <div className="rounded-full p-5 bg-gradient-to-br from-orange-400 to-orange-700 ring-8 ring-orange-400/10">
                            {status === "Listening" ? <Mic size={32}/> : <AudioLines size={32} className="motion-safe:animate-pulse"/>}
                        </div>
                    </div>
                    <p role="status" className="text-sm text-orange-200 font-semibold">{status}</p>
                    {(status === "Listening" || status.startsWith("Speaking")) && (
                        <div className="flex items-center justify-center gap-3 text-xs text-slate-300">
                            Mic input
                            <meter aria-label="Microphone level" className="w-28" min="0" max="1" value={level} />
                        </div>
                    )}
                    <p className="text-lg leading-relaxed break-words">{prompt}</p>
                    {heard && <p className="text-sm text-slate-300 break-words">You said “{heard}”</p>}
                    {summary && <div className="rounded-xl bg-slate-800 text-left p-4 break-words text-sm">
                        <p className="text-orange-300 font-medium mb-1">Trip details</p>{summary}
                    </div>}
                    <p className="text-xs leading-5 text-slate-300">
                        AI-generated voice. Say “stop” to close. After submission, the mic turns off and the result plays aloud.
                    </p>
                </>}
                {error && <p role="alert">{error}</p>}
                <div className="flex justify-center">
                    <button type="button" onClick={() => finish()}
                        className="inline-flex gap-2 items-center rounded-full px-5 py-3 bg-red-700 hover:bg-red-600 text-sm font-semibold">
                        <PhoneOff size={16}/>{error ? "Close" : "End conversation"}
                    </button>
                </div>
            </div>
        </dialog>
    </>);
}
