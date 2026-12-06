import { Canvas } from "@react-three/fiber";
import RoboticHand from "./components/RoboticHand";
import { connectSerial } from "./communication/serialConnection";
import { useState, useRef, useEffect } from "react";
import { connectWokwiMqtt } from "./communication/mqttConnection";
import { connectLocalWebcam } from "./communication/webcamConnection";
import "./App.css";

const fingers = [
  "Thumb",
  "Index",
  "Middle",
  "Ring",
  "Little"
];

export default function App() {
  const [connected, setConnected] = useState(false);
  const [disconnectSerial, setDisconnectSerial] = useState(null);

  async function handleConnect() {
    try {
      const disconnect = await connectSerial((data) => {
        setSensors({
          Thumb: Math.round(data.thumb / 180 * 100),
          Index: Math.round(data.index / 180 * 100),
          Middle: Math.round(data.middle / 180 * 100),
          Ring: Math.round(data.ring / 180 * 100),
          Little: Math.round(data.little / 180 * 100)
        });
      });

      setDisconnectSerial(() => disconnect);
      setConnected(true);

    } catch (error) {
      console.error(error);
      alert(error.message);
    }
  }

  async function handleDisconnect() {
    if (disconnectSerial) {
      await disconnectSerial();
      setDisconnectSerial(null);
      setConnected(false);
    }
  }

  const [sensors, setSensors] = useState({
    Thumb: 0,
    Index: 0,
    Middle: 0,
    Ring: 0,
    Little: 0
  });

  function updateSensor(name, value) {
    setSensors(previous => ({
      ...previous,
      [name]: Number(value)
    }));
  }

  function applyGesture(value) {
    setSensors({
      Thumb: value,
      Index: value,
      Middle: value,
      Ring: value,
      Little: value
    });
  }

  const sensorValues = (
    Array.isArray(sensors)
      ? sensors
      : Object.values(sensors ?? {})
  ).map(Number);

  const mqttClientRef = useRef(null);

  const [mqttStatus, setMqttStatus] = useState("disconnected");

  const webcamSocketRef = useRef(null);

  const [webcamStatus, setWebcamStatus] = useState("disconnected");

  useEffect(() => {
    return () => {
      mqttClientRef.current?.end(true);
    };
  }, []);

  function handleConnectWokwi() {
    if (mqttClientRef.current) return;

    setMqttStatus("connecting");

    mqttClientRef.current = connectWokwiMqtt({
      onStatus: setMqttStatus,



      onData: (data) => {
        const toPercent = value =>
          Math.max(0, Math.min(100, Math.round(Number(value) / 180 * 100)));

        setSensors({
          Thumb: toPercent(data.thumb),
          Index: toPercent(data.index),
          Middle: toPercent(data.middle),
          Ring: toPercent(data.ring),
          Little: toPercent(data.little)
        });
      }


    });
  }


  function handleConnectWebcam() {
    if (
      webcamSocketRef.current &&
      (
        webcamSocketRef.current.readyState === WebSocket.OPEN ||
        webcamSocketRef.current.readyState === WebSocket.CONNECTING
      )
    ) {
      return;
    }

    setWebcamStatus("connecting");

    const socket = connectLocalWebcam({
      onStatus: setWebcamStatus,

      onData: (data) => {
        console.log("[WEBCAM DATA]", data);

        if (!data.hand_detected) {
          setSensors({
            Thumb: 0,
            Index: 0,
            Middle: 0,
            Ring: 0,
            Little: 0
          });

          setHandPose(DEFAULT_HAND_POSE);
          return;
        }

        const toPercent = value => {
          const number = Number(value);

          return Number.isFinite(number)
            ? Math.max(0, Math.min(100, Math.round(number)))
            : 0;
        };

        // Update individual finger movements
        setSensors({
          Thumb: toPercent(data.thumb),
          Index: toPercent(data.index),
          Middle: toPercent(data.middle),
          Ring: toPercent(data.ring),
          Little: toPercent(data.little)
        });

        // THIS WAS MISSING!
        // Update the entire robotic hand position.
        if (data.pose) {
          setHandPose(data.pose);
        }

        console.log("[HAND POSITION]", data.pose);
      }
    });

    webcamSocketRef.current = socket;
  }

  function handleDisconnectWokwi() {
    mqttClientRef.current?.end(true);
    mqttClientRef.current = null;

    setMqttStatus("disconnected");
  }


  function handleConnectWebcam() {
    if (
      webcamSocketRef.current &&
      (
        webcamSocketRef.current.readyState === WebSocket.OPEN ||
        webcamSocketRef.current.readyState === WebSocket.CONNECTING
      )
    ) {
      return;
    }

    setWebcamStatus("connecting");

    const socket = connectLocalWebcam({
      onStatus: (status) => {
        setWebcamStatus(status);
      },

      onData: (data) => {
        const toPercent = (value) => {
          const number = Number(value);

          return Number.isFinite(number)
            ? Math.max(0, Math.min(100, Math.round(number)))
            : 0;
        };

        setSensors({
          Thumb: toPercent(data.thumb),
          Index: toPercent(data.index),
          Middle: toPercent(data.middle),
          Ring: toPercent(data.ring),
          Little: toPercent(data.little)
        });
      }
    });

    webcamSocketRef.current = socket;
  }

  function handleDisconnectWebcam() {
    if (webcamSocketRef.current) {
      webcamSocketRef.current.close();
      webcamSocketRef.current = null;
    }

    setWebcamStatus("disconnected");
  }

  useEffect(() => {
    return () => {
      if (webcamSocketRef.current) {
        webcamSocketRef.current.onclose = null;
        webcamSocketRef.current.close();
      }
    };
  }, []);

  const DEFAULT_HAND_POSE = {
    x: 0,
    y: 0,
    pitch: 0,
    yaw: 0,
    roll: 0,
    scale: 1
  };

  const [handPose, setHandPose] = useState(DEFAULT_HAND_POSE);


  const isGrasping =
    sensorValues[0] >= 65 &&
    sensorValues[1] >= 65;

  return (
    <main className="dashboard">
      <header>
        <h1>ROBOTIC HAND SIMULATOR</h1>
        <p>Five-Finger Flex Sensor Simulation</p>
      </header>

      <section className="workspace">

        <div className="hand-view">
          <Canvas camera={{ position: [3.8, 2.2, 4.5], fov: 42 }}>
            <RoboticHand sensors={sensorValues} pose={handPose} />
          </Canvas>
        </div>

        <aside className="controls">
          <h2>Sensor Controls</h2>

          {fingers.map(name => (
            <div className="sensor" key={name}>
              <label>
                {name}
                <span>{sensors[name]}%</span>
              </label>

              <input
                type="range"
                min="0"
                max="100"
                value={sensors[name]}
                disabled={mqttStatus === "connected" || webcamStatus === "connected"}
                onChange={e =>
                  updateSensor(name, e.target.value)
                }
              />
            </div>
          ))}

          <h2>Gesture Presets</h2>

          <button onClick={() => applyGesture(0)}>
            Open Hand
          </button>

          <button onClick={() => applyGesture(100)}>
            Closed Fist
          </button>

          <button onClick={() => applyGesture(50)}>
            Half Closed
          </button>

          <h2>Wokwi Simulation</h2>

          <p>
            Connection: {mqttStatus}
          </p>

          <button
            onClick={handleConnectWokwi}
            disabled={
              mqttStatus === "connected" ||
              mqttStatus === "connecting" ||
              mqttStatus === "reconnecting"
            }
          >
            Connect Wokwi
          </button>

          <button
            onClick={handleDisconnectWokwi}
            disabled={mqttStatus === "disconnected"}
          >
            Disconnect
          </button>


          <h2>Webcam Hand Tracking</h2>

          <p>
            Camera Status: {webcamStatus}
          </p>

          <button
            onClick={handleConnectWebcam}
            disabled={
              webcamStatus === "connected" ||
              webcamStatus === "connecting"
            }
          >
            Start Webcam Control
          </button>

          <button
            onClick={handleDisconnectWebcam}
            disabled={webcamStatus === "disconnected"}
          >
            Disconnect Webcam
          </button>


        </aside>

        <div className="grip-status">
          <span>
            {isGrasping ? "OBJECT GRABBED" : "HAND OPEN / RELEASED"}
          </span>
        </div>

      </section>
    </main>
  );
}
