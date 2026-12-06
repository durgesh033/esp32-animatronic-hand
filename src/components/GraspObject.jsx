
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";

export default function GraspObject({ grasping }) {
    const objectRef = useRef();

    useFrame((_, delta) => {
        if (!objectRef.current) return;

        const smooth = 1 - Math.exp(-6 * delta);

        // Position between thumb and index
        const target = grasping
            ? [-0.42, 0.08, 0.65]
            : [1.35, -0.05, 0.85];

        const position = objectRef.current.position;

        position.x += (target[0] - position.x) * smooth;
        position.y += (target[1] - position.y) * smooth;
        position.z += (target[2] - position.z) * smooth;
    });

    return (
        <mesh
            ref={objectRef}
            position={[1.35, -0.05, 0.85]}
            castShadow
        >
            <sphereGeometry args={[0.22, 40, 40]} />

            <meshStandardMaterial
                color="#ff9d42"
                metalness={0.25}
                roughness={0.25}
            />
        </mesh>
    );
}
