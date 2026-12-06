import asyncio
import json
import math
import time
from pathlib import Path

import cv2
import mediapipe as mp
from websockets.asyncio.server import serve


# ============================================================
# CONFIGURATION
# ============================================================

MODEL_PATH = Path(__file__).with_name("hand_landmarker.task")
WS_HOST = "127.0.0.1"
WS_PORT = 8765
CAMERA_INDEX = 0

clients = set()

HAND_CONNECTIONS = [
    (0, 1), (1, 2), (2, 3), (3, 4),
    (0, 5), (5, 6), (6, 7), (7, 8),
    (5, 9), (9, 10), (10, 11), (11, 12),
    (9, 13), (13, 14), (14, 15), (15, 16),
    (13, 17), (17, 18), (18, 19), (19, 20),
    (0, 17),
]

FINGER_NAMES = ("thumb", "index", "middle", "ring", "little")


# ============================================================
# WEBSOCKET SERVER
# ============================================================

async def websocket_handler(websocket):
    clients.add(websocket)
    print("[WS] React client connected")

    try:
        await websocket.wait_closed()
    finally:
        clients.discard(websocket)
        print("[WS] React client disconnected")


async def broadcast(data):
    if not clients:
        return

    message = json.dumps(data, separators=(",", ":"))
    stale_clients = []

    for client in list(clients):
        try:
            await client.send(message)
        except Exception:
            stale_clients.append(client)

    for client in stale_clients:
        clients.discard(client)


# ============================================================
# GEOMETRY AND FINGER BEND CALCULATION
# ============================================================

def clamp(value, low=0.0, high=100.0):
    return max(low, min(high, value))


def point(landmarks, index):
    landmark = landmarks[index]
    return (landmark.x, landmark.y, landmark.z)


def get_angle(a, b, c):
    """Return the 3D angle ABC in degrees; 180 degrees is straight."""
    ba = [a[i] - b[i] for i in range(3)]
    bc = [c[i] - b[i] for i in range(3)]

    dot = sum(ba[i] * bc[i] for i in range(3))
    norm_ba = math.sqrt(sum(value * value for value in ba))
    norm_bc = math.sqrt(sum(value * value for value in bc))

    if norm_ba < 1e-8 or norm_bc < 1e-8:
        return 180.0

    cosine = clamp(dot / (norm_ba * norm_bc), -1.0, 1.0)
    return math.degrees(math.acos(cosine))


def finger_flex_score(points, mcp, pip, dip, tip):
    """Combine PIP and DIP flexion into one bend score."""
    pip_angle = get_angle(points[mcp], points[pip], points[dip])
    dip_angle = get_angle(points[pip], points[dip], points[tip])

    pip_flex = max(0.0, 180.0 - pip_angle)
    dip_flex = max(0.0, 180.0 - dip_angle)

    return 0.75 * pip_flex + 0.25 * dip_flex


def calculate_raw_bends(landmarks):
    """Return uncalibrated flexion scores for all five fingers."""
    points = [point(landmarks, index) for index in range(21)]

    thumb_mcp = get_angle(points[1], points[2], points[3])
    thumb_ip = get_angle(points[2], points[3], points[4])

    thumb_score = (
        0.35 * max(0.0, 180.0 - thumb_mcp)
        + 0.65 * max(0.0, 180.0 - thumb_ip)
    )

    return {
        "thumb": thumb_score,
        "index": finger_flex_score(points, 5, 6, 7, 8),
        "middle": finger_flex_score(points, 9, 10, 11, 12),
        "ring": finger_flex_score(points, 13, 14, 15, 16),
        "little": finger_flex_score(points, 17, 18, 19, 20),
    }


def normalize_bends(raw, open_reference, closed_reference):
    """Normalize each finger independently using open and closed calibration."""
    result = {}

    for name in FINGER_NAMES:
        open_value = open_reference[name]
        closed_value = closed_reference[name]
        movement_range = closed_value - open_value

        if abs(movement_range) < 10.0:
            # Fallback when the calibration range is too small.
            percentage = ((raw[name] - 5.0) / 85.0) * 100.0
        else:
            # Works even if the measured direction is reversed.
            percentage = ((raw[name] - open_value) / movement_range) * 100.0

        result[name] = int(round(clamp(percentage)))

    return result


def fallback_bends(raw):
    """Usable provisional mapping before the user calibrates."""
    return {
        name: int(round(clamp(((value - 5.0) / 85.0) * 100.0)))
        for name, value in raw.items()
    }


# ============================================================
# WHOLE-HAND POSITION AND ORIENTATION
# ============================================================

def angle_difference(current, reference):
    """Shortest signed angular difference in radians."""
    return (current - reference + math.pi) % (2.0 * math.pi) - math.pi


def calculate_hand_pose(image_landmarks, world_landmarks):
    # Average a few palm landmarks for a stable palm centre.
    palm_ids = (0, 5, 9, 13, 17)
    center_x = sum(image_landmarks[i].x for i in palm_ids) / len(palm_ids)
    center_y = sum(image_landmarks[i].y for i in palm_ids) / len(palm_ids)

    # The frame is mirrored before landmark detection, so this matches
    # the user's mirrored webcam preview.
    position_x = clamp((center_x - 0.5) * 2.0, -1.0, 1.0)
    position_y = clamp((0.5 - center_y) * 1.4, -0.7, 0.7)

    # Screen-plane wrist roll from the index-to-pinky palm direction.
    p5 = image_landmarks[5]
    p17 = image_landmarks[17]
    roll = math.atan2(-(p17.y - p5.y), p17.x - p5.x)

    def subtract(a, b):
        return [a[i] - b[i] for i in range(3)]

    def cross(a, b):
        return [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]

    across_palm = subtract(point(world_landmarks, 17), point(world_landmarks, 5))
    toward_fingers = subtract(point(world_landmarks, 9), point(world_landmarks, 0))
    normal = cross(across_palm, toward_fingers)

    normal_length = math.sqrt(sum(value * value for value in normal))
    if normal_length > 1e-8:
        normal = [value / normal_length for value in normal]

    # Keep the normal in a consistent hemisphere to reduce flips.
    if normal[2] < 0:
        normal = [-value for value in normal]

    yaw = math.atan2(normal[0], max(normal[2], 0.001))
    pitch = math.atan2(-normal[1], max(normal[2], 0.001))

    dx = p17.x - p5.x
    dy = p17.y - p5.y
    palm_span = math.sqrt(dx * dx + dy * dy)

    return {
        "x": float(position_x),
        "y": float(position_y),
        "pitch": float(pitch),
        "yaw": float(yaw),
        "roll": float(roll),
        "palm_span": float(palm_span),
    }


# ============================================================
# DRAW HAND LANDMARKS
# ============================================================

def draw_landmarks(frame, landmarks):
    height, width, _ = frame.shape
    pixels = []

    for landmark in landmarks:
        x = int(clamp(landmark.x * width, 0, width - 1))
        y = int(clamp(landmark.y * height, 0, height - 1))
        pixels.append((x, y))

    for start, end in HAND_CONNECTIONS:
        cv2.line(frame, pixels[start], pixels[end], (0, 220, 130), 2)

    for x, y in pixels:
        cv2.circle(frame, (x, y), 4, (0, 255, 255), -1)


# ============================================================
# WEBCAM
# ============================================================

def open_camera():
    camera = cv2.VideoCapture(CAMERA_INDEX, cv2.CAP_DSHOW)

    if not camera.isOpened():
        camera.release()
        camera = cv2.VideoCapture(CAMERA_INDEX)

    if not camera.isOpened():
        raise RuntimeError(
            "Cannot open webcam. Check Windows camera permissions "
            "or close other applications using the camera."
        )

    camera.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
    camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
    camera.set(cv2.CAP_PROP_FPS, 30)
    return camera


# ============================================================
# MAIN APPLICATION
# ============================================================

async def main():
    if not MODEL_PATH.exists():
        raise FileNotFoundError(
            f"Model not found: {MODEL_PATH}\n"
            "Place hand_landmarker.task inside the vision-bridge folder."
        )

    camera = open_camera()

    options = mp.tasks.vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(
            model_asset_path=str(MODEL_PATH)
        ),
        running_mode=mp.tasks.vision.RunningMode.VIDEO,
        num_hands=1,
        min_hand_detection_confidence=0.6,
        min_hand_presence_confidence=0.6,
        min_tracking_confidence=0.6,
    )

    previous_values = {name: 0 for name in FINGER_NAMES}
    open_reference = None
    closed_reference = None
    neutral_pose = None
    neutral_palm_span = None

    last_timestamp = 0
    last_log = 0.0

    print("\n[CAMERA] Webcam started")
    print("[VISION] Initializing MediaPipe...")

    try:
        with mp.tasks.vision.HandLandmarker.create_from_options(options) as landmarker:
            print("[VISION] Hand tracker ready")

            async with serve(websocket_handler, WS_HOST, WS_PORT):
                print(f"[WS] Server running at ws://{WS_HOST}:{WS_PORT}")
                print("[READY] Focus the camera window for calibration keys:")
                print("        O = calibrate OPEN hand + neutral wrist")
                print("        C = calibrate CLOSED hand")
                print("        R = reset calibration")
                print("        Q = quit")

                while True:
                    success, frame = camera.read()
                    if not success:
                        print("[CAMERA] Frame capture failed")
                        break

                    # Mirror before processing so movement matches the preview.
                    frame = cv2.flip(frame, 1)
                    rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                    mp_image = mp.Image(
                        image_format=mp.ImageFormat.SRGB,
                        data=rgb,
                    )

                    timestamp = int(time.monotonic() * 1000)
                    timestamp = max(timestamp, last_timestamp + 1)
                    last_timestamp = timestamp

                    result = landmarker.detect_for_video(mp_image, timestamp)
                    detected = bool(result.hand_landmarks)

                    raw_values = None
                    raw_pose = None
                    pose = {
                        "x": 0.0,
                        "y": 0.0,
                        "pitch": 0.0,
                        "yaw": 0.0,
                        "roll": 0.0,
                        "scale": 1.0,
                    }

                    if detected:
                        image_landmarks = result.hand_landmarks[0]
                        if result.hand_world_landmarks:
                            world_landmarks = result.hand_world_landmarks[0]
                        else:
                            world_landmarks = image_landmarks

                        raw_values = calculate_raw_bends(world_landmarks)
                        raw_pose = calculate_hand_pose(image_landmarks, world_landmarks)

                        if open_reference is not None and closed_reference is not None:
                            current_values = normalize_bends(
                                raw_values,
                                open_reference,
                                closed_reference,
                            )
                        else:
                            current_values = fallback_bends(raw_values)

                        # Low-pass smoothing for the five finger channels.
                        for name in FINGER_NAMES:
                            previous_values[name] = int(round(
                                0.65 * previous_values[name]
                                + 0.35 * current_values[name]
                            ))

                        draw_landmarks(frame, image_landmarks)
                        cv2.putText(
                            frame,
                            "HAND DETECTED",
                            (15, 35),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.8,
                            (0, 255, 100),
                            2,
                        )

                        # Keep orientation neutral until the user presses O.
                        if neutral_pose is not None:
                            for axis in ("pitch", "yaw", "roll"):
                                pose[axis] = clamp(
                                    angle_difference(raw_pose[axis], neutral_pose[axis]),
                                    -0.75,
                                    0.75,
                                )

                        pose["x"] = raw_pose["x"]
                        pose["y"] = raw_pose["y"]

                        if neutral_palm_span and neutral_palm_span > 1e-6:
                            pose["scale"] = clamp(
                                raw_pose["palm_span"] / neutral_palm_span,
                                0.75,
                                1.35,
                            )

                    else:
                        # Return the virtual fingers and pose to neutral if tracking is lost.
                        for name in FINGER_NAMES:
                            previous_values[name] = 0

                        cv2.putText(
                            frame,
                            "SHOW YOUR HAND",
                            (15, 35),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.8,
                            (0, 180, 255),
                            2,
                        )

                    # Draw live readings on the camera preview.
                    for index, name in enumerate(FINGER_NAMES):
                        cv2.putText(
                            frame,
                            f"{name.upper()}: {previous_values[name]}%",
                            (15, 75 + index * 30),
                            cv2.FONT_HERSHEY_SIMPLEX,
                            0.58,
                            (255, 255, 255),
                            2,
                        )

                    cv2.putText(
                        frame,
                        "O: OPEN CALIBRATION | C: CLOSED CALIBRATION | R: RESET | Q: QUIT",
                        (10, frame.shape[0] - 15),
                        cv2.FONT_HERSHEY_SIMPLEX,
                        0.40,
                        (255, 255, 255),
                        1,
                    )

                    # Display and handle keys INSIDE the frame loop.
                    cv2.imshow("Robotic Hand - Webcam Tracking", frame)
                    key = cv2.waitKey(1) & 0xFF

                    if key == ord("o") and detected and raw_values is not None:
                        open_reference = raw_values.copy()
                        neutral_pose = {
                            axis: raw_pose[axis]
                            for axis in ("pitch", "yaw", "roll")
                        }
                        neutral_palm_span = raw_pose["palm_span"]
                        print("[CALIBRATION] OPEN HAND + NEUTRAL POSE SAVED")

                    elif key == ord("c") and detected and raw_values is not None:
                        closed_reference = raw_values.copy()
                        print("[CALIBRATION] CLOSED HAND SAVED")

                    elif key == ord("r"):
                        open_reference = None
                        closed_reference = None
                        neutral_pose = None
                        neutral_palm_span = None
                        print("[CALIBRATION] RESET")

                    elif key == ord("q"):
                        break

                    payload = {
                        "source": "webcam",
                        "hand_detected": detected,
                        **previous_values,
                        "pose": pose,
                        "calibrated": (
                            open_reference is not None
                            and closed_reference is not None
                        ),
                    }

                    await broadcast(payload)

                    if time.time() - last_log >= 0.5:
                        print("[HAND]", json.dumps(payload))
                        last_log = time.time()

                    # Yield to the asyncio WebSocket server each frame.
                    await asyncio.sleep(0)

    finally:
        camera.release()
        cv2.destroyAllWindows()
        print("\n[STOPPED] Webcam tracker stopped")


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nStopped by user")
    except Exception as error:
        print(f"\n[ERROR] {error}")
