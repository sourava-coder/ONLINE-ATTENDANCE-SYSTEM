import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  ArrowRight,
  AlertTriangle,
  Camera,
  CheckCircle2,
  Hash,
  LoaderCircle,
  MapPin,
  QrCode,
  RefreshCw,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  captureVideoFrame,
  extractFaceDescriptorFromVideo,
  loadFaceRecognitionModels,
} from '../lib/faceCapture';
import type { ActiveSessionBanner } from '../shared/types';

interface AttendanceScannerModalProps {
  open: boolean;
  mode: 'qr' | 'session';
  activeSessions: ActiveSessionBanner[];
  initialSessionId?: number | null;
  faceEnrolled: boolean;
  faceConsentGiven: boolean;
  gpsRadiusDefault: number;
  onClose: () => void;
  onSuccess: () => void;
  onRequestEnroll: () => void;
}

type AttendanceOption = 'gps' | 'otp';
type CameraMode = 'off' | 'qr' | 'face';
type CameraFacingMode = 'user' | 'environment';
type QrScanPayload = { sessionId: number; token: string };
type AttendanceSubmit = (
  verificationOption: 'qr' | AttendanceOption,
  descriptor?: number[],
  qrPayload?: QrScanPayload
) => Promise<void>;

export function AttendanceScannerModal({
  open,
  mode,
  activeSessions,
  initialSessionId,
  faceEnrolled,
  faceConsentGiven,
  gpsRadiusDefault,
  onClose,
  onSuccess,
  onRequestEnroll,
}: AttendanceScannerModalProps) {
  const [selectedSessionId, setSelectedSessionId] = useState(
    initialSessionId || activeSessions[0]?.sessionId || 0
  );
  const [option, setOption] = useState<AttendanceOption>('gps');
  const [qrStage, setQrStage] = useState<'selfie' | 'scan'>('selfie');
  const [selfiePreview, setSelfiePreview] = useState<string | null>(null);
  const [selfieDescriptor, setSelfieDescriptor] = useState<number[] | null>(null);
  const [cameraMode, setCameraMode] = useState<CameraMode>('off');
  const [cameraFacingMode, setCameraFacingMode] = useState<CameraFacingMode>('environment');
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'ready' | 'error'>('idle');
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const submissionLockRef = useRef(false);
  const submitAttendanceRef = useRef<AttendanceSubmit | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraMode('off');
  }, []);

  const startCamera = useCallback(
    async (nextMode: Exclude<CameraMode, 'off'>, facingMode: CameraFacingMode) => {
      stopCamera();
      setCameraError(null);

      if (!window.isSecureContext) {
        setCameraError('Camera access requires HTTPS. Open this site using its secure HTTPS address on your phone.');
        return;
      }
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError('This browser does not support camera access. Open the site in an up-to-date browser.');
        return;
      }

      setCameraStarting(true);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facingMode }, width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        streamRef.current = stream;
        if (nextMode === 'face') {
          await loadFaceRecognitionModels();
        }
        setCameraFacingMode(facingMode);
        setCameraMode(nextMode);
      } catch (error) {
        stopCamera();
        const message = error instanceof Error ? error.message : 'Camera or face model unavailable.';
        setCameraError(
          !window.isSecureContext
            ? 'Camera access requires HTTPS. Open this site using its secure HTTPS address on your phone.'
            : `Camera permission or face model error: ${message}. Allow camera access in browser site settings and retry.`
        );
      } finally {
        setCameraStarting(false);
      }
    },
    [stopCamera]
  );

  useEffect(() => {
    if (!open) {
      stopCamera();
      return;
    }

    setSelectedSessionId(initialSessionId || activeSessions[0]?.sessionId || 0);
    setOption('gps');
    setQrStage('selfie');
    setSelfiePreview(null);
    setSelfieDescriptor(null);
    setOtpCode('');
    setCoords(null);
    setGpsStatus('idle');
    setGpsError(null);
    setCameraError(null);
    setSubmitError(null);
    setSubmitSuccess(null);
    if (mode === 'qr' && faceEnrolled && faceConsentGiven) {
      void startCamera('face', 'user');
    } else {
      stopCamera();
    }

    return stopCamera;
  }, [open, mode, initialSessionId, faceEnrolled, faceConsentGiven, startCamera, stopCamera]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || cameraMode === 'off' || !streamRef.current) return;
    video.srcObject = streamRef.current;
    void video.play().catch(() => {
      setCameraError('The browser could not start camera playback. Check camera permission and retry.');
    });
  }, [cameraMode]);

  useEffect(() => {
    if (!open || mode !== 'session' || selectedSessionId) return;
    const nextSession = activeSessions.find((session) => !session.alreadyMarked) ?? activeSessions[0];
    if (nextSession) setSelectedSessionId(nextSession.sessionId);
  }, [activeSessions, mode, open, selectedSessionId]);

  const selectedSession = activeSessions.find((session) => session.sessionId === selectedSessionId);
  const activeRadius = selectedSession?.radiusMeters ?? gpsRadiusDefault;

  const captureLiveSelfie = async () => {
    const video = videoRef.current;
    if (!video) {
      setCameraError('Start the front camera before capturing your selfie.');
      return;
    }

    setCameraError(null);
    setSubmitError(null);
    try {
      const capture = await extractFaceDescriptorFromVideo(video);
      const preview = captureVideoFrame(video);
      if (!capture || !preview) {
        setCameraError('Keep exactly one face centered in the camera, then capture again.');
        return;
      }

      setSelfieDescriptor(capture.descriptor);
      setSelfiePreview(preview);
      setCameraError(null);
      stopCamera();
    } catch (error) {
      setCameraError(error instanceof Error ? error.message : 'Unable to capture your selfie.');
    }
  };

  const retakeLiveSelfie = () => {
    setQrStage('selfie');
    setSelfieDescriptor(null);
    setSelfiePreview(null);
    setCameraError(null);
    void startCamera('face', 'user');
  };

  const proceedToQrScan = () => {
    if (!selfieDescriptor) {
      setCameraError('Capture your live selfie before scanning the classroom QR.');
      return;
    }
    setQrStage('scan');
    setCameraError(null);
    setSubmitError(null);
    void startCamera('qr', 'environment');
  };

  const submitAttendance = async (
    verificationOption: 'qr' | AttendanceOption,
    descriptor?: number[],
    qrPayload?: QrScanPayload
  ) => {
    if (submissionLockRef.current) return;
    submissionLockRef.current = true;
    setSubmitting(true);
    setSubmitError(null);
    setSubmitSuccess(null);

    try {
      const response = await apiFetch<{ status: string; message: string }>(
        '/api/student/attendance/submit',
        {
          method: 'POST',
          body: JSON.stringify({
            verificationOption,
            sessionId: qrPayload?.sessionId ?? (selectedSessionId || undefined),
            qrToken: verificationOption === 'qr' ? qrPayload?.token : undefined,
            faceDescriptor: verificationOption === 'qr' ? descriptor : undefined,
            otpCode: verificationOption === 'otp' ? otpCode.trim() : undefined,
            latitude: verificationOption === 'gps' ? coords?.lat ?? null : null,
            longitude: verificationOption === 'gps' ? coords?.lng ?? null : null,
          }),
        }
      );
      setSubmitSuccess(response.message);
      stopCamera();
      onSuccess();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Attendance verification failed.';
      setSubmitError(message);
    } finally {
      submissionLockRef.current = false;
      setSubmitting(false);
    }
  };

  useEffect(() => {
    submitAttendanceRef.current = submitAttendance;
  });

  useEffect(() => {
    if (cameraMode !== 'qr' || qrStage !== 'scan' || !selfieDescriptor) return;

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    let active = true;
    let frameId = 0;

    const scanFrame = () => {
      if (!active) return;
      const video = videoRef.current;
      if (video && context && video.readyState === video.HAVE_ENOUGH_DATA) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const image = context.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(image.data, image.width, image.height);
        if (decoded?.data) {
          const match = decoded.data.match(/^BECQR:(\d+)\.[^.]+\.(\d+)\.([a-f\d]+)$/i);
          if (!match) {
            setCameraError('That is not a live BEC attendance QR. Keep the classroom QR in view.');
          } else {
            active = false;
            const qrPayload = { sessionId: Number(match[1]), token: decoded.data };
            setSelectedSessionId(qrPayload.sessionId);
            setCameraError(null);
            setSubmitError(null);
            setSubmitSuccess(null);
            stopCamera();

            const submit = submitAttendanceRef.current;
            if (submit) {
              void submit('qr', selfieDescriptor, qrPayload);
            } else {
              setSubmitError('Attendance verification is not ready. Please scan the QR again.');
            }
            return;
          }
        }
      }
      frameId = requestAnimationFrame(scanFrame);
    };

    frameId = requestAnimationFrame(scanFrame);
    return () => {
      active = false;
      cancelAnimationFrame(frameId);
    };
  }, [cameraMode, qrStage, selfieDescriptor, stopCamera]);

  const scanGpsLocation = () => {
    setGpsError(null);
    setCoords(null);
    if (!window.isSecureContext) {
      setGpsStatus('error');
      setGpsError('Location access requires HTTPS. Open this site using its secure HTTPS address on your phone.');
      return;
    }
    if (!navigator.geolocation) {
      setGpsStatus('error');
      setGpsError('This browser does not support location access. Use the PIN option instead.');
      return;
    }

    setGpsStatus('locating');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setCoords({
          lat: Number(position.coords.latitude.toFixed(6)),
          lng: Number(position.coords.longitude.toFixed(6)),
        });
        setGpsStatus('ready');
      },
      (error) => {
        setGpsStatus('error');
        setGpsError(
          error.code === error.PERMISSION_DENIED
            ? 'Location permission was denied. Allow location in browser site settings, or use the PIN option.'
            : `Location scan failed: ${error.message}. Retry or use the PIN option.`
        );
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  };

  const handleSessionSubmit = () => {
    setSubmitError(null);
    if (!selectedSessionId || !selectedSession) {
      setSubmitError('The live class is still loading. Please wait a moment and retry.');
      return;
    }
    if (selectedSession.alreadyMarked) {
      setSubmitError('Attendance is already marked for this session.');
      return;
    }
    if (option === 'gps' && !coords) {
      setSubmitError('Scan your current location first, or choose the PIN option.');
      return;
    }
    if (option === 'otp' && !/^\d{4}$/.test(otpCode.trim())) {
      setSubmitError('Enter the current 4-digit PIN shown by your faculty.');
      return;
    }
    void submitAttendance(option);
  };

  if (!open) return null;

  const activeFaceCamera = cameraMode === 'face';
  const activeQrCamera = cameraMode === 'qr';
  const targetSession = selectedSession || activeSessions.find((session) => !session.alreadyMarked);

  return (
    <div
      className="fixed inset-0 z-50 bg-[#12365A]/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'qr' ? 'Scan QR and verify face' : 'Location or PIN attendance'}
    >
      <div className="w-full max-w-xl bg-white rounded-t-3xl sm:rounded-3xl border border-[#DCEEFF] shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 z-10 bg-gradient-to-r from-[#0066D9] via-[#087CF0] to-[#19C9F4] text-white px-5 py-4 flex items-center justify-between">
          <div>
            <h2 className="font-extrabold text-base">
              {mode === 'qr'
                ? qrStage === 'selfie'
                  ? 'BEC East · Live Selfie'
                  : 'BEC Fast-Scan QR'
                : 'Mark Attendance'}
            </h2>
            <p className="text-xs text-white/90">
              {mode === 'qr'
                ? qrStage === 'selfie'
                  ? 'Step 1 of 2 · Capture a live selfie to verify attendance.'
                  : 'Step 2 of 2 · Scan the faculty QR to mark attendance.'
                : 'Use only the classroom location scan or the 4-digit PIN.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close attendance"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {mode === 'qr' ? (
            <section className="space-y-4">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 rounded-2xl bg-[#F0F5FB] p-3">
                <div className={`flex items-center gap-2 text-xs font-bold ${qrStage === 'selfie' ? 'text-[#087CF0]' : 'text-[#0E9F6E]'}`}>
                  <span className={`grid h-7 w-7 place-items-center rounded-full text-white ${qrStage === 'selfie' ? 'bg-[#087CF0]' : 'bg-[#12C98B]'}`}>
                    {qrStage === 'scan' ? <CheckCircle2 className="h-4 w-4" /> : '1'}
                  </span>
                  <span>Live Selfie</span>
                </div>
                <ArrowRight className="h-4 w-4 text-[#9AABBD]" aria-hidden="true" />
                <div className={`flex items-center justify-end gap-2 text-xs font-bold ${qrStage === 'scan' ? 'text-[#087CF0]' : 'text-[#9AABBD]'}`}>
                  <span>Fast Scan QR</span>
                  <span className={`grid h-7 w-7 place-items-center rounded-full text-white ${qrStage === 'scan' ? 'bg-[#087CF0]' : 'bg-[#DCE5EF]'}`}>
                    2
                  </span>
                </div>
              </div>

              {targetSession && (
                <div className="rounded-2xl bg-[#F8FAFC] border border-[#E5EAF0] p-3">
                  <p className="text-[10px] font-bold tracking-wider text-[#9AABBD]">LIVE CLASS</p>
                  <p className="mt-0.5 text-sm font-bold text-[#12365A]">
                    {targetSession.subjectCode} · {targetSession.subjectName}
                  </p>
                  <p className="text-xs text-[#71859B]">
                    {targetSession.classroomName}
                  </p>
                </div>
              )}

              {(!faceEnrolled || !faceConsentGiven) ? (
                <div className="rounded-xl bg-[#FFFBEB] border border-[#F59E0B]/40 p-4 space-y-3">
                  <p className="text-xs font-semibold text-[#92400E]">
                    Face enrollment and consent are required for QR attendance. You can still mark attendance using the live-session location or PIN option.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      onClose();
                      onRequestEnroll();
                    }}
                    className="px-3 py-2 rounded-lg bg-[#087CF0] text-white text-xs font-bold"
                  >
                    Go to face enrollment
                  </button>
                </div>
              ) : (
                <>
                  <div className="relative overflow-hidden rounded-2xl border-2 border-[#087CF0] bg-[#081327]">
                    {qrStage === 'selfie' && selfiePreview ? (
                      <img
                        src={selfiePreview}
                        alt="Captured live selfie preview"
                        className={`h-64 w-full object-contain ${cameraFacingMode === 'user' ? '-scale-x-100' : ''}`}
                      />
                    ) : (activeFaceCamera && qrStage === 'selfie') || (activeQrCamera && qrStage === 'scan') ? (
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className={`h-64 w-full object-cover ${activeFaceCamera && cameraFacingMode === 'user' ? '-scale-x-100' : ''}`}
                      />
                    ) : (
                      <div className="grid h-64 place-items-center text-center text-sm text-white/80">
                        <span>
                          {submitting ? (
                            <span className="inline-flex items-center gap-2">
                              <LoaderCircle className="h-5 w-5 animate-spin" />
                              Verifying attendance...
                            </span>
                          ) : cameraStarting ? (
                            <span className="inline-flex items-center gap-2">
                              <LoaderCircle className="h-5 w-5 animate-spin" />
                              Starting camera...
                            </span>
                          ) : submitSuccess ? (
                            'Attendance verified.'
                          ) : 'Camera is paused.'}
                        </span>
                      </div>
                    )}
                    {activeQrCamera && qrStage === 'scan' && (
                      <div className="pointer-events-none absolute inset-x-7 inset-y-6 rounded-3xl border-2 border-[#19C9F4]/90" />
                    )}
                    {selfiePreview && qrStage === 'selfie' && (
                      <span className="absolute right-3 top-3 rounded-full bg-[#12C98B] px-3 py-1 text-xs font-bold text-white">
                        <CheckCircle2 className="mr-1 inline h-4 w-4" />
                        Selfie Ready
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-[#71859B]">
                    {qrStage === 'selfie'
                      ? 'Center your face and tap Capture Live Selfie. No blink is needed. The photo stays on this device.'
                      : 'Use the rear camera to align the live classroom QR inside the frame. The selfie descriptor is used for face matching.'}
                  </p>

                  {cameraError && (
                    <div role="alert" className="rounded-xl bg-[#FFF2F3] border border-[#FF5364]/30 p-3 space-y-2">
                      <p className="text-xs font-semibold text-[#D62839]">{cameraError}</p>
                      {!selfiePreview && !activeQrCamera && !activeFaceCamera && (
                        <button
                          type="button"
                          onClick={() => void startCamera(qrStage === 'selfie' ? 'face' : 'qr', qrStage === 'selfie' ? 'user' : 'environment')}
                          className="px-3 py-1.5 rounded-lg bg-[#087CF0] text-white text-xs font-bold"
                        >
                          Retry camera
                        </button>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    {qrStage === 'selfie' ? (
                      selfiePreview ? (
                        <>
                          <button
                            type="button"
                            onClick={retakeLiveSelfie}
                            disabled={submitting}
                            className="flex items-center justify-center gap-2 rounded-xl bg-[#EEF3F9] px-3 py-3 text-xs font-bold text-[#12365A] disabled:opacity-60"
                          >
                            <RefreshCw className="h-4 w-4" />
                            Retake
                          </button>
                          <button
                            type="button"
                            onClick={proceedToQrScan}
                            disabled={!selfieDescriptor || submitting}
                            className="flex items-center justify-center gap-2 rounded-xl bg-[#079A78] px-3 py-3 text-xs font-bold text-white disabled:opacity-60"
                          >
                            <QrCode className="h-4 w-4" />
                            Proceed to QR
                            <ArrowRight className="h-4 w-4" />
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void captureLiveSelfie()}
                          disabled={!activeFaceCamera || submitting}
                          className="col-span-2 flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] px-3 py-3.5 text-sm font-extrabold text-white disabled:opacity-60"
                        >
                          <Camera className="h-4 w-4" />
                          Capture Live Selfie
                        </button>
                      )
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={retakeLiveSelfie}
                          disabled={submitting}
                          className="flex items-center justify-center gap-2 rounded-xl bg-[#EEF3F9] px-3 py-3 text-xs font-bold text-[#12365A] disabled:opacity-60"
                        >
                          <RefreshCw className="h-4 w-4" />
                          Retake Selfie
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            activeQrCamera
                              ? void startCamera('qr', cameraFacingMode === 'environment' ? 'user' : 'environment')
                              : void startCamera('qr', 'environment')
                          }
                          disabled={submitting || cameraStarting}
                          className="flex items-center justify-center gap-2 rounded-xl bg-[#EEF3F9] px-3 py-3 text-xs font-bold text-[#12365A] disabled:opacity-60"
                        >
                          <Camera className="h-4 w-4" />
                          {activeQrCamera ? 'Switch Lens' : 'Retry QR Scan'}
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </section>
          ) : (
            <section className="space-y-4">
              {targetSession ? (
                <div className="rounded-xl bg-[#F4FAFF] border border-[#DCEEFF] p-3">
                  <p className="text-xs font-extrabold text-[#12365A]">
                    {targetSession.subjectCode} — {targetSession.subjectName}
                  </p>
                  <p className="text-[11px] text-[#71859B] mt-1">
                    {targetSession.facultyName} · {targetSession.classroomName}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl bg-[#F4FAFF] border border-[#DCEEFF] p-3 text-xs text-[#71859B]">
                  No live class session is available yet. This popup appears when faculty starts attendance.
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOption('gps');
                    setSubmitError(null);
                  }}
                  aria-pressed={option === 'gps'}
                  className={`p-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 ${
                    option === 'gps'
                      ? 'bg-[#087CF0] border-[#087CF0] text-white'
                      : 'bg-[#F4FAFF] border-[#DCEEFF] text-[#12365A]'
                  }`}
                >
                  <MapPin className="w-4 h-4" />
                  Location scan
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOption('otp');
                    setSubmitError(null);
                  }}
                  aria-pressed={option === 'otp'}
                  className={`p-3 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 ${
                    option === 'otp'
                      ? 'bg-[#087CF0] border-[#087CF0] text-white'
                      : 'bg-[#F4FAFF] border-[#DCEEFF] text-[#12365A]'
                  }`}
                >
                  <Hash className="w-4 h-4" />
                  PIN
                </button>
              </div>

              {option === 'gps' ? (
                <div className="rounded-2xl bg-[#F7FBFF] border border-[#DCEEFF] p-4 space-y-3">
                  <p className="text-xs text-[#71859B]">
                    Scan your current location. The server checks it is within {activeRadius}m of the classroom.
                    HTTPS and location permission are required.
                  </p>
                  <button
                    type="button"
                    onClick={scanGpsLocation}
                    disabled={gpsStatus === 'locating'}
                    className="w-full py-3 rounded-xl bg-[#087CF0] text-white text-xs font-extrabold disabled:opacity-60"
                  >
                    {gpsStatus === 'locating' ? 'Scanning location…' : coords ? 'Rescan location' : 'Allow & scan location'}
                  </button>
                  {coords && (
                    <p className="text-xs font-semibold text-[#0E9F6E] bg-[#ECFDF5] px-3 py-2 rounded-lg">
                      Location captured: {coords.lat}, {coords.lng}
                    </p>
                  )}
                  {gpsError && <p role="alert" className="text-xs font-semibold text-[#D62839]">{gpsError}</p>}
                </div>
              ) : (
                <div className="rounded-2xl bg-[#F7FBFF] border border-[#DCEEFF] p-4 space-y-2">
                  <label htmlFor="attendance-pin" className="text-xs font-extrabold text-[#12365A]">
                    Enter the current 4-digit PIN shown by faculty
                  </label>
                  <input
                    id="attendance-pin"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={4}
                    value={otpCode}
                    onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="0000"
                    className="w-full px-4 py-3 rounded-xl border border-[#DCEEFF] bg-white text-center text-2xl font-mono font-extrabold tracking-[0.45em] text-[#0066D9]"
                  />
                </div>
              )}
            </section>
          )}

          {submitError && (
            <div role="alert" className="p-3.5 rounded-xl bg-[#FFF2F3] border border-[#FF5364]/40 text-xs font-semibold text-[#D62839] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          {submitSuccess && (
            <div role="status" className="p-3.5 rounded-xl bg-[#ECFDF5] border border-[#12C98B]/40 text-xs font-semibold text-[#0E9F6E] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitSuccess}</span>
            </div>
          )}

          {mode === 'session' && (
            <button
              type="button"
              onClick={handleSessionSubmit}
              disabled={submitting || !targetSession || targetSession.alreadyMarked}
              className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#087CF0] to-[#0066D9] text-white font-extrabold text-sm disabled:opacity-60"
            >
              {submitting ? 'Checking…' : option === 'gps' ? 'Verify location & mark present' : 'Verify PIN & mark present'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
