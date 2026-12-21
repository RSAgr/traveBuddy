// Convert mono Web Audio frames to 50 ms packets of signed 16 kHz PCM.
class VoiceCapture extends AudioWorkletProcessor {
    constructor() {
        super();
        this.frame = new Int16Array(800);
        this.pos = this.sum = this.samples = this.phase = 0;
    }
    process(inputs) {
        const channel = inputs[0]?.[0];
        if (!channel) return true;
        for (const value of channel) {
            this.sum += value;
            this.samples++;
            this.phase += 16000;
            if (this.phase < sampleRate) continue;
            this.phase -= sampleRate;
            const mono = Math.max(-1, Math.min(1, this.sum / this.samples));
            this.frame[this.pos++] = Math.round(mono * 32767);
            this.sum = this.samples = 0;
            if (this.pos === this.frame.length) {
                this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
                this.frame = new Int16Array(800);
                this.pos = 0;
            }
        }
        return true;
    }
}
registerProcessor("voice-capture", VoiceCapture);
