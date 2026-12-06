
import mqtt from "mqtt";

const BROKER =
    "wss://broker.hivemq.com:8884/mqtt";

const TOPIC = "rhand/sim/7f3a91/telemetry";

export function connectWokwiMqtt({ onData, onStatus }) {

    const client = mqtt.connect(BROKER, {
        clientId: `rhand-web-${Math.random().toString(16).slice(2, 10)}`,
        clean: true,
        connectTimeout: 10000,
        reconnectPeriod: 3000,
        keepalive: 30
    });

    client.on("connect", () => {
        client.subscribe(TOPIC, { qos: 0 }, (error) => {
            if (error) {
                onStatus("error");
                console.error("MQTT subscription error:", error);
            } else {
                onStatus("connected");
            }
        });
    });

    client.on("reconnect", () => onStatus("reconnecting"));
    client.on("offline", () => onStatus("offline"));
    client.on("close", () => onStatus("disconnected"));

    client.on("error", (error) => {
        console.error("MQTT error:", error);
        onStatus("error");
    });

    client.on("message", (topic, payload) => {
        if (topic !== TOPIC) return;

        try {
            const data = JSON.parse(payload.toString());

            const keys = [
                "thumb",
                "index",
                "middle",
                "ring",
                "little"
            ];

            const valid = keys.every(
                key => Number.isFinite(Number(data[key]))
            );

            if (valid) onData(data);

        } catch (error) {
            console.error("Invalid MQTT payload:", error);
        }
    });

    return client;
}
