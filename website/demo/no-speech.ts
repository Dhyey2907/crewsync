/** The speech engine is a large download and the preview has no microphone, so it stays out. */
export const env = {backends: {onnx: {wasm: {}}}, allowLocalModels: false};
export const pipeline = () => Promise.reject(new Error('Not in the preview'));
