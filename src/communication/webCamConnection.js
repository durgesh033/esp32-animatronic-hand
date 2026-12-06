
const WEBCAM_URL = "ws://127.0.0.1:8765";

export function connectLocalWebcam({ onData, onStatus }) {
    const socket = new WebSocket(WEBCAM_URL);

    socket.onopen = () => {
        console.log("[WEBCAM] Connected");
        onStatus("connected");
    };

    socket.onmessage = (event) => {
        try {
            const data = JSON.parse(event.data);

            if (data.source !== "webcam") return;

            onData(data);
        } catch (error) {
            console.error("[WEBCAM] Invalid data:", error);
        }
    };

    socket.onerror = (error) => {
        console.error("[WEBCAM] Connection error:", error);
        onStatus("error");
    };

    socket.onclose = () => {
        console.log("[WEBCAM] Disconnected");
        onStatus("disconnected");
    };

    return socket;
}
