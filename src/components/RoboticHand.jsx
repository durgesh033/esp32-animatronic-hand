
import { useRef, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Vector3 } from "three";

import {
    OrbitControls,
    ContactShadows,
    RoundedBox
} from "@react-three/drei";

import Finger from "./Finger";
import GraspObject from "./GraspObject";

export default function RoboticHand({ sensors, pose = {} }) {
    const handRootRef = useRef(null);
    const { camera } = useThree();

    // Reusable vectors for camera-relative movement
    const cameraRight = useMemo(() => new Vector3(), []);
    const cameraUp = useMemo(() => new Vector3(), []);
    const targetPosition = useMemo(() => new Vector3(), []);

    const smoothValue = (current, target, smooth) =>
        current + (target - current) * smooth;

    useFrame((_, delta) => {
        const hand = handRootRef.current;
        if (!hand) return;

        const smooth = 1 - Math.exp(-7 * delta);

        const getValue = (key, fallback = 0) => {
            const value = Number(pose?.[key]);
            return Number.isFinite(value) ? value : fallback;
        };

        // Normalize incoming webcam position
        const x = Math.max(-1, Math.min(1, getValue("x")));
        const y = Math.max(-1, Math.min(1, getValue("y")));

        // Increase movement range so it is clearly visible
        const movementX = x * 1.8;
        const movementY = y * 1.35;

        // Get screen-right and screen-up directions
        cameraRight
            .set(1, 0, 0)
            .applyQuaternion(camera.quaternion);

        cameraUp
            .set(0, 1, 0)
            .applyQuaternion(camera.quaternion);

        // Calculate target position relative to camera
        targetPosition
            .copy(cameraRight)
            .multiplyScalar(movementX)
            .addScaledVector(cameraUp, movementY);

        // Smoothly move entire hand
        hand.position.lerp(targetPosition, smooth);

        // Wrist and palm orientation
        const pitch = Math.max(-0.75, Math.min(0.75, getValue("pitch")));
        const yaw = Math.max(-0.75, Math.min(0.75, getValue("yaw")));
        const roll = Math.max(-0.75, Math.min(0.75, getValue("roll")));

        hand.rotation.x = smoothValue(
            hand.rotation.x, pitch, smooth
        );

        hand.rotation.y = smoothValue(
            hand.rotation.y, yaw, smooth
        );

        hand.rotation.z = smoothValue(
            hand.rotation.z, roll, smooth
        );

        // Approximate movement toward and away from camera
        const targetScale = Math.max(
            0.75,
            Math.min(1.35, getValue("scale", 1))
        );

        const nextScale = smoothValue(
            hand.scale.x, targetScale, smooth
        );

        hand.scale.setScalar(nextScale);
    });

    // Five sensor values
    const sensorValues = (
        Array.isArray(sensors)
            ? sensors
            : [
                sensors?.Thumb ?? sensors?.thumb,
                sensors?.Index ?? sensors?.index,
                sensors?.Middle ?? sensors?.middle,
                sensors?.Ring ?? sensors?.ring,
                sensors?.Little ?? sensors?.little
            ]
    ).map(value => {
        const number = Number(value ?? 0);

        return Number.isFinite(number)
            ? Math.max(0, Math.min(100, number))
            : 0;
    });

    // Pinch detection
    const isGrasping =
        sensorValues[0] >= 65 &&
        sensorValues[1] >= 65;

    const fingers = [
        { name: "Index", x: -0.57, length: 1.02, width: 0.17 },
        { name: "Middle", x: -0.22, length: 1.15, width: 0.18 },
        { name: "Ring", x: 0.15, length: 1.09, width: 0.17 },
        { name: "Little", x: 0.49, length: 0.92, width: 0.15 }
    ];

    return (
        <>
            <color attach="background" args={["#111a26"]} />

            <ambientLight intensity={1.4} />

            <directionalLight
                position={[4, 6, 7]}
                intensity={3}
                castShadow
            />

            <pointLight position={[-4, 2, 4]} intensity={1.5} />

            {/* Entire robotic hand moves as one unit */}
            <group ref={handRootRef}>

                {/* Main palm */}
                <RoundedBox
                    args={[1.85, 1.0, 0.42]}
                    radius={0.20}
                    smoothness={10}
                    position={[0, -0.38, 0]}
                    castShadow
                    receiveShadow
                >
                    <meshStandardMaterial
                        color="#cbd5df"
                        metalness={0.68}
                        roughness={0.3}
                    />
                </RoundedBox>

                {/* Palm panel */}
                <RoundedBox
                    args={[1.25, 0.57, 0.035]}
                    radius={0.12}
                    smoothness={8}
                    position={[0, -0.40, 0.222]}
                >
                    <meshStandardMaterial
                        color="#718397"
                        metalness={0.8}
                        roughness={0.28}
                    />
                </RoundedBox>

                {/* Finger mounting joints */}
                {fingers.map(finger => (
                    <group
                        key={finger.name}
                        position={[finger.x, 0.08, 0.20]}
                    >
                        <mesh>
                            <cylinderGeometry
                                args={[0.105, 0.105, 0.12, 32]}
                            />
                            <meshStandardMaterial
                                color="#273746"
                                metalness={0.9}
                                roughness={0.25}
                            />
                        </mesh>
                    </group>
                ))}

                {/* Four independently controlled fingers */}
                {fingers.map((finger, index) => (
                    <Finger
                        key={finger.name}
                        {...finger}
                        y={0.08}
                        z={0.25}
                        bend={sensorValues[index + 1]}
                    />
                ))}

                {/* Thumb mount */}
                <mesh position={[-0.87, -0.40, 0.29]}>
                    <sphereGeometry args={[0.17, 32, 32]} />
                    <meshStandardMaterial
                        color="#273746"
                        metalness={0.9}
                        roughness={0.25}
                    />
                </mesh>

                {/* Thumb */}
                <Finger
                    x={-0.91}
                    y={-0.38}
                    z={0.32}
                    length={0.83}
                    width={0.19}
                    thumb
                    bend={sensorValues[0]}
                />

                {/* Wrist */}
                <RoundedBox
                    args={[1.15, 0.38, 0.40]}
                    radius={0.13}
                    smoothness={8}
                    position={[0, -1.02, 0]}
                    castShadow
                >
                    <meshStandardMaterial
                        color="#8799aa"
                        metalness={0.78}
                        roughness={0.3}
                    />
                </RoundedBox>

                {/* Wrist connector */}
                <mesh position={[0, -1.24, 0]}>
                    <cylinderGeometry args={[0.38, 0.38, 0.16, 40]} />
                    <meshStandardMaterial
                        color="#263645"
                        metalness={0.9}
                        roughness={0.25}
                    />
                </mesh>

                {/* Graspable object */}
                <GraspObject grasping={isGrasping} />

            </group>

            <ContactShadows
                position={[0, -1.5, -0.5]}
                opacity={0.4}
                scale={5}
                blur={2}
            />

            <OrbitControls
                enablePan={false}
                minDistance={3}
                maxDistance={7}
                target={[0, 0, 0]}
            />
        </>
    );
}
