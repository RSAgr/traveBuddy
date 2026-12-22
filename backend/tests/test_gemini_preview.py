import asyncio
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

import gemini_preview as gemini


def test_key_reloads_without_exporting_other_env_values(tmp_path, monkeypatch):
    path = tmp_path / ".env"
    monkeypatch.setenv("TRAVEBUDDY_ENV_FILE", str(path))
    monkeypatch.setenv("GEMINI_VOICE_KEY", "")
    assert not gemini.api_key()
    for value in ("first-placeholder", "second-placeholder"):
        path.write_text("GEMINI_API_KEY=" + value + "\nUNRELATED=ignored\n", encoding="utf8")
        assert gemini.api_key() == value
        assert value not in json.dumps(gemini.setup())


def test_only_audio_planner_and_draft_responses_are_allowed():
    frame = gemini.to_google({"bytes": b"\x00\x01"})
    assert frame["realtimeInput"]["audio"] == {"mimeType": "audio/pcm;rate=16000", "data": "AAE="}
    assert gemini.setup()["setup"]["tools"][0]["functionDeclarations"][0]["name"] == "update_trip"
    with pytest.raises(ValueError):
        gemini.to_google({"text": '{"type":"setup","model":"other"}'})
    with pytest.raises(ValueError):
        gemini.to_google({"bytes": bytes(9000)})


def test_only_preview_origin_can_connect():
    client = SimpleNamespace(headers={"origin": "https://example.org"}, close=AsyncMock())
    with patch.object(gemini, "connect") as connect:
        asyncio.run(gemini.gemini(client))
        connect.assert_not_called()
        client.close.assert_awaited_once_with(code=1008)


def test_gemini_bridge_with_fake_provider():
    async def scenario():
        events = []
        packets = asyncio.Queue()
        browser = asyncio.Queue()
        upstream = []

        class Remote:
            async def send(self, raw):
                upstream.append(json.loads(raw))
            async def recv(self):
                return '{"setupComplete":{}}'
            def __aiter__(self):
                return self
            async def __anext__(self):
                return json.dumps(await packets.get())

        async def record(event):
            events.append(event)

        client = SimpleNamespace(receive=browser.get, send_json=record, send_bytes=record)
        task = asyncio.create_task(gemini.bridge(client, Remote()))
        await browser.put({"type":"websocket.receive", "bytes":b"\0\1"})
        await packets.put({"serverContent": {"modelTurn": {"parts": [{"inlineData":
            {"mimeType": "audio/pcm;rate=24000", "data":"AgM="}}]}}})
        await packets.put({"serverContent": {"interrupted":True}})
        await packets.put({"toolCall": {"functionCalls": [{"id":"1", "name":"update_trip"}]}})
        for _ in range(50):
            if len(events) == 5 and len(upstream) == 2:
                break
            await asyncio.sleep(0.002)
        await browser.put({"type":"websocket.disconnect"})
        await asyncio.wait_for(task, 1)
        assert events[0] == {"type":"ready"}
        assert events[2] == b"\2\3"
        assert events[3]["interrupted"]
        assert events[4]["calls"][0]["name"] == "update_trip"
        assert upstream[0]["setup"]["generationConfig"]["responseModalities"] == ["AUDIO"]
        assert upstream[1]["realtimeInput"]["audio"]["data"] == "AAE="
    asyncio.run(scenario())


def test_readout_releases_slot_after_last_audio_without_browser_disconnect():
    async def scenario():
        events = []
        browser = asyncio.Queue()
        await browser.put({"type": "websocket.receive", "text": '{"type":"planner","text":"Total 1200"}'})
        result_sent = asyncio.Event()

        class Remote:
            async def send(self, raw):
                if "realtimeInput" in json.loads(raw):
                    result_sent.set()

            async def recv(self):
                return '{"setupComplete":{}}'

            async def __aiter__(self):
                await result_sent.wait()
                yield json.dumps({"serverContent": {"turnComplete": True, "modelTurn": {"parts": [
                    {"inlineData": {"mimeType": "audio/pcm;rate=24000", "data": "AgM="}}
                ]}}})
                await asyncio.Future()

        async def record(event):
            events.append(event)

        client = SimpleNamespace(receive=browser.get, send_json=record, send_bytes=record)
        await asyncio.wait_for(gemini.bridge(client, Remote(), readout=True), 1)
        assert events == [{"type": "ready"}, b"\x02\x03", {"type": "turn", "turnComplete": True}]

    asyncio.run(scenario())


def test_end_signal_is_local_and_readout_refuses_mic():
    client = SimpleNamespace(receive=AsyncMock(return_value={"type": "websocket.receive", "text": '{"type": "end"}'}))
    remote = SimpleNamespace(send=AsyncMock())
    asyncio.run(gemini.upload(client, remote))
    remote.send.assert_not_awaited()
    with pytest.raises(ValueError):
        gemini.to_google({"bytes": b"\x00\x01"}, readout=True)


def test_public_voice_requires_dedicated_key_and_expected_origin(monkeypatch):
    monkeypatch.delenv("TRAVEBUDDY_VOICE_ORIGIN", raising=False)
    monkeypatch.delenv("GEMINI_VOICE_KEY", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "text-only")
    client = SimpleNamespace(headers={"origin": gemini.DEFAULT_ORIGIN}, close=AsyncMock())
    with patch.object(gemini, "serve_voice", new_callable=AsyncMock) as serve:
        assert asyncio.run(gemini.public_config()) == {"gemini": False}
        asyncio.run(gemini.public_voice(client))
        client.close.assert_awaited_once_with(code=1008)
        monkeypatch.setenv("GEMINI_VOICE_KEY", "placeholder")
        assert asyncio.run(gemini.public_config()) == {"gemini": True}
        client.headers["origin"] += ".example.org"
        asyncio.run(gemini.public_voice(client))
        serve.assert_not_called()
        client.headers["origin"] = gemini.DEFAULT_ORIGIN
        asyncio.run(gemini.public_voice(client))
        serve.assert_awaited_once_with(client, "placeholder", public=True)


def test_voice_quota(monkeypatch):
    monkeypatch.setattr(gemini, "starts", gemini.deque())
    assert all(gemini.reserve_start(0) for _ in range(8))
    assert not gemini.reserve_start(59)
    assert all(gemini.reserve_start(60 + n * 10) for n in range(22))
    assert not gemini.reserve_start(3599)
    assert gemini.reserve_start(3600)
