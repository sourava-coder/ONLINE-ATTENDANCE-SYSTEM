type FaceApiModule = typeof import('@vladmandic/face-api');
export interface LiveFaceCapture {
  descriptor: number[];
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

  return {
    descriptor: Array.from(detections[0].descriptor),
  };
}

export async function extractFaceDescriptorFromImageData(
  imageData: string
): Promise<LiveFaceCapture | null> {
  const image = new Image();
  image.src = imageData;
  await image.decode();

  await loadFaceRecognitionModels();
  const faceapi = await loadFaceApi();
  const detections = await faceapi
    .detectAllFaces(
      image,
      new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.6 })
    )
    .withFaceLandmarks()
    .withFaceDescriptors();

  if (detections.length !== 1) return null;

  return {
    descriptor: Array.from(detections[0].descriptor),
  };
}

export function captureVideoFrame(video: HTMLVideoElement): string | null {
  if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext('2d');
  if (!context) return null;

  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}
