
import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";

function Joint({ width }) {
    return (
        <group>
            {/* Dark hinge housing */}
            <RoundedBox
                args={[width * 1.12, width * 0.42, width * 0.82]}
                radius={width * 0.16}
                smoothness={5}
            >
                <meshStandardMaterial
                    color="#202b37"
                    metalness={0.85}
                    roughness={0.3}
                />
            </RoundedBox>

            {/* Visible metallic hinge cap */}
            <mesh position={[0, 0, width * 0.48]}>
                <cylinderGeometry
                    args={[width * 0.23, width * 0.23, 0.045, 24]}
                />
                <meshStandardMaterial
                    color="#d6e0e8"
                    metalness={1}
                    roughness={0.18}
                />
            </mesh>
        </group>
    );
}

function Segment({ length, width }) {
    return (
        <group>
            {/* Main finger shell */}
            <RoundedBox
                args={[width, length, width * 0.78]}
                radius={width * 0.22}
                smoothness={8}
                position={[0, length / 2, 0]}
                castShadow
            >
                <meshStandardMaterial
                    color="#d5dee6"
                    metalness={0.78}
                    roughness={0.25}
                />
            </RoundedBox>

            {/* Dorsal mechanical plate */}
            <RoundedBox
                args={[width * 0.45, length * 0.62, 0.025]}
                radius={0.025}
                smoothness={5}
                position={[0, length * 0.52, width * 0.40]}
            >
                <meshStandardMaterial
                    color="#8799aa"
                    metalness={0.9}
                    roughness={0.22}
                />
            </RoundedBox>
        </group>
    );
}

export default function Finger({
    x,
    y = 0.08,
    z = 0.18,
    bend = 0,
    length = 1,
    width = 0.16,
    thumb = false
}) {
    const rootRef = useRef();
    const baseRef = useRef();
    const middleRef = useRef();
    const tipRef = useRef();

    const amount = Math.max(
        0,
        Math.min(100, Number(bend) || 0)
    ) / 100;

    const segment = length / 3;

    const base = amount * (thumb ? 0.65 : 0.9);
    const middle = amount * (thumb ? 0.95 : 1.0);
    const tip = amount * (thumb ? 0.6 : 0.65);

    useFrame((_, delta) => {
        const smooth = 1 - Math.exp(-10 * delta);

        if (baseRef.current) {
            baseRef.current.rotation.x +=
                (base - baseRef.current.rotation.x) * smooth;
        }

        if (middleRef.current) {
            middleRef.current.rotation.x +=
                (middle - middleRef.current.rotation.x) * smooth;
        }

        if (tipRef.current) {
            tipRef.current.rotation.x +=
                (tip - tipRef.current.rotation.x) * smooth;
        }

        // Thumb opposition
        if (rootRef.current && thumb) {
            const target = 0.8 - amount * 1.15;

            rootRef.current.rotation.z +=
                (target - rootRef.current.rotation.z) * smooth;
        }
    });

    return (
        <group
            ref={rootRef}
            position={[x, y, z]}
            rotation={[0, 0, thumb ? 0.8 : 0]}
        >
            <Segment length={segment} width={width} />

            <group
                ref={baseRef}
                position={[0, segment, 0]}
            >
                <Joint width={width} />

                <Segment
                    length={segment}
                    width={width * 0.92}
                />

                <group
                    ref={middleRef}
                    position={[0, segment, 0]}
                >
                    <Joint width={width * 0.92} />

                    <Segment
                        length={segment * 0.94}
                        width={width * 0.84}
                    />

                    <group
                        ref={tipRef}
                        position={[0, segment * 0.94, 0]}
                    >
                        <Joint width={width * 0.82} />

                        {/* Soft robotic fingertip */}
                        <RoundedBox
                            args={[
                                width * 0.78,
                                segment * 0.72,
                                width * 0.75
                            ]}
                            radius={width * 0.25}
                            smoothness={8}
                            position={[0, segment * 0.36, 0]}
                            castShadow
                        >
                            <meshStandardMaterial
                                color="#263544"
                                metalness={0.45}
                                roughness={0.42}
                            />
                        </RoundedBox>
                    </group>
                </group>
            </group>
        </group>
    );
}
