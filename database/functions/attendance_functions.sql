-- ============================================================================
-- BEC Smart College Attendance Management System
-- PostgreSQL Functions & Transaction-Safe Attendance Submission
-- ============================================================================

-- Haversine distance in meters (WGS-84)
CREATE OR REPLACE FUNCTION public.haversine_distance_meters(
  lat1 DOUBLE PRECISION,
  lon1 DOUBLE PRECISION,
  lat2 DOUBLE PRECISION,
  lon2 DOUBLE PRECISION
)
RETURNS DOUBLE PRECISION
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  r CONSTANT DOUBLE PRECISION := 6371000.0;
  dlat DOUBLE PRECISION := RADIANS(lat2 - lat1);
  dlon DOUBLE PRECISION := RADIANS(lon2 - lon1);
  a DOUBLE PRECISION;
  c DOUBLE PRECISION;
BEGIN
  a := SIN(dlat / 2)^2 + COS(RADIANS(lat1)) * COS(RADIANS(lat2)) * SIN(dlon / 2)^2;
  c := 2 * ATAN2(SQRT(a), SQRT(1 - a));
  RETURN ROUND((r * c)::NUMERIC, 1)::DOUBLE PRECISION;
END;
$$;

-- Transaction-safe attendance submission RPC with server-side GPS, expiry, enrollment & duplicate guard
CREATE OR REPLACE FUNCTION public.submit_student_attendance(
  p_session_id BIGINT,
  p_student_id BIGINT,
  p_method TEXT,
  p_qr_verified SMALLINT,
  p_otp_verified SMALLINT,
  p_student_lat DOUBLE PRECISION,
  p_student_lng DOUBLE PRECISION,
  p_face_verified SMALLINT,
  p_face_confidence DOUBLE PRECISION,
  p_face_photo_data TEXT DEFAULT NULL,
  p_override_reason TEXT DEFAULT NULL
)
RETURNS TABLE(record_id BIGINT, final_status TEXT, distance_meters DOUBLE PRECISION)
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
  v_sess RECORD;
  v_distance DOUBLE PRECISION;
  v_gps_ok BOOLEAN := FALSE;
  v_primary_ok BOOLEAN := FALSE;
  v_status TEXT;
  v_rec_id BIGINT;
BEGIN
  SELECT s.*, c.latitude AS room_lat, c.longitude AS room_lng, c.radius_meters
  INTO v_sess
  FROM public.attendance_sessions s
  JOIN public.classrooms c ON c.id = s.classroom_id
  WHERE s.id = p_session_id
  FOR UPDATE;

  IF NOT FOUND OR v_sess.status <> 'active' THEN
    RAISE EXCEPTION 'Attendance session is not active';
  END IF;

  IF p_method IN ('qr', 'otp') AND NOW() > v_sess.token_expires_at THEN
    RAISE EXCEPTION 'Session QR/OTP token has expired';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.student_enrollments se
    WHERE se.student_id = p_student_id
      AND se.subject_id = v_sess.subject_id
      AND se.section_id = v_sess.section_id
      AND se.academic_session_id = v_sess.academic_session_id
  ) THEN
    RAISE EXCEPTION 'Student is not enrolled in this subject and section';
  END IF;

  IF p_student_lat IS NOT NULL AND p_student_lng IS NOT NULL THEN
    v_distance := public.haversine_distance_meters(p_student_lat, p_student_lng, v_sess.room_lat, v_sess.room_lng);
    v_gps_ok := v_distance <= v_sess.radius_meters;
  ELSE
    v_distance := NULL;
    v_gps_ok := FALSE;
  END IF;

  -- Option 1: QR + Face Photo | Option 2: GPS + Face | Option 3: 4-Digit OTP + Face
  IF p_method = 'qr' THEN
    v_primary_ok := p_qr_verified = 1;
  ELSIF p_method = 'gps' THEN
    v_primary_ok := v_gps_ok;
  ELSIF p_method = 'otp' THEN
    v_primary_ok := p_otp_verified = 1;
  ELSE
    v_primary_ok := FALSE;
  END IF;

  IF v_primary_ok AND p_face_verified = 1 THEN
    v_status := 'present';
  ELSE
    v_status := 'manual_review';
  END IF;

  INSERT INTO public.attendance_records (
    session_id, student_id, status, method,
    qr_verified, otp_verified, gps_verified, gps_distance_meters,
    student_lat, student_lng, face_verified, face_confidence, face_photo_data, override_reason
  ) VALUES (
    p_session_id, p_student_id, v_status, p_method,
    p_qr_verified, p_otp_verified, CASE WHEN v_gps_ok THEN 1 ELSE 0 END, v_distance,
    p_student_lat, p_student_lng, p_face_verified, p_face_confidence, p_face_photo_data, p_override_reason
  )
  RETURNING id INTO v_rec_id;

  RETURN QUERY SELECT v_rec_id, v_status, v_distance;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_student_attendance(
  BIGINT, BIGINT, TEXT, SMALLINT, SMALLINT, DOUBLE PRECISION, DOUBLE PRECISION,
  SMALLINT, DOUBLE PRECISION, TEXT, TEXT
) FROM PUBLIC, anon, authenticated;
