type FaceApiModule = typeof import('@vladmandic/face-api');
type EyePoint = { x: number; y: number };

export interface LiveFaceCapture {
  descriptor: number[];
  eyeAspectRatio: number;
}

let faceApiPromise: Promise<FaceApiModule> | null = null;
let modelLoadPromise: Promise<void> | null = null;

async function loadFaceApi(): Promise<FaceApiModule> {
  if (!faceApiPromise) faceApiPromise = import('@vladmandic/face-api');
  return faceApiPromise;
}

export async function loadFaceRecognitionModels(): Promise<void> {
  const faceapi = await loadFaceApi();
  if (!modelLoadPromise) {
    modelLoadPromise = Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri('/face-models'),
      faceapi.nets.faceLandmark68Net.loadFromUri('/face-models'),
      faceapi.nets.faceRecognitionNet.loadFromUri('/face-models'),
    ]).then(() => undefined);
  }

  try {
    await modelLoadPromise;
  } catch (error) {
    modelLoadPromise = null;
    throw error;
  }
}

function distance(a: EyePoint, b: EyePoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function getEyeAspectRatio(points: EyePoint[]): number | null {
  if (points.length !== 6) return null;
  const width = distance(points[0], points[3]);
  if (width === 0) return null;
  return (
    distance(points[1], points[5]) +
    distance(points[2], points[4])
  ) / (2 * width);
}

export async function extractFaceDescriptorFromVideo(
  video: HTMLVideoElement
): Promise<LiveFaceCapture | null> {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  await loadFaceRecognitionModels();
  const faceapi = await loadFaceApi();
  const detections = await faceapi
    .detectAllFaces(
      video,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.6 })
    )
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (detections.length !== 1) return null;

  const landmarks = detections[0].landmarks;
  const leftEyeRatio = getEyeAspectRatio(landmarks.getLeftEye());
  const rightEyeRatio = getEyeAspectRatio(landmarks.getRightEye());
  if (leftEyeRatio === null || rightEyeRatio === null) return null;

  return {
    descriptor: Array.from(detections[0].descriptor),
    eyeAspectRatio: (leftEyeRatio + rightEyeRatio) / 2,
  };
}
