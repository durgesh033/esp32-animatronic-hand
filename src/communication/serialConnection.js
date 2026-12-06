
export async function connectSerial(onData) {
    // Check browser support
    if (!("serial" in navigator)) {
        throw new Error(
            "Web Serial API is not supported. Use Chrome or Edge."
        );
    }

    // Ask user to select ESP32
    const port = await navigator.serial.requestPort();

    // Connect at the ESP32 baud rate
    await port.open({ baudRate: 115200 });

    const decoder = new TextDecoderStream();
    const readableStreamClosed = port.readable.pipeTo(
        decoder.writable
    );

    const reader = decoder.readable.getReader();

    let buffer = "";

    async function readLoop() {
        try {
            while (true) {
                const { value, done } = await reader.read();

                if (done) break;

                buffer += value;

                const lines = buffer.split("\n");
                buffer = lines.pop() || "";

                for (const line of lines) {
                    try {
                        const data = JSON.parse(line.trim());

                        onData(data);
                    } catch (error) {
                        console.log("Invalid serial data:", line);
                    }
                }
            }
        } catch (error) {
            console.error("Serial reading error:", error);
        }
    }

    readLoop();

    return async function disconnect() {
        try {
            await reader.cancel();
            reader.releaseLock();
            await port.close();
            await readableStreamClosed.catch(() => { });
        } catch (error) {
            console.error("Disconnect error:", error);
        }
    };
}
