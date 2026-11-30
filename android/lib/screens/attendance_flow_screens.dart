import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import '../services/api_service.dart';
import '../theme/bec_theme.dart';

class QrScannerAndVerifyScreen extends StatefulWidget {
  final List<dynamic> activeSessions;
  const QrScannerAndVerifyScreen({super.key, required this.activeSessions});

  @override
  State<QrScannerAndVerifyScreen> createState() => _QrScannerAndVerifyScreenState();
}

class _QrScannerAndVerifyScreenState extends State<QrScannerAndVerifyScreen> {
  // Verify attendance with the active class QR, campus GPS, or rotating OTP.
  String _option = 'qr';
  String _qrToken = '';
  final _otpCtrl = TextEditingController();
  double? _lat;
  double? _lng;
  String _gpsMessage = 'Tap Scan GPS to verify classroom location';
  bool _submitting = false;
  String? _error;

  Future<void> _fetchGps() async {
    LocationPermission perm = await Geolocator.checkPermission();
    if (perm == LocationPermission.denied) {
      perm = await Geolocator.requestPermission();
    }
    if (perm == LocationPermission.denied || perm == LocationPermission.deniedForever) {
      setState(() => _gpsMessage = 'GPS permission denied — switch to Option 3 (4-Digit Code)');
      return;
    }
    final pos = await Geolocator.getCurrentPosition(desiredAccuracy: LocationAccuracy.high);
    setState(() {
      _lat = pos.latitude;
      _lng = pos.longitude;
      _gpsMessage = 'GPS Locked: ${pos.latitude.toStringAsFixed(5)}, ${pos.longitude.toStringAsFixed(5)}';
    });
  }

  Future<void> _submit() async {
    setState(() {
      _submitting = true;
      _error = null;
    });
    try {
      final sessionId = widget.activeSessions.isNotEmpty ? widget.activeSessions.first['sessionId'] : null;
      final res = await BecApiService.instance.post('/api/student/attendance/submit', {
        'verificationOption': _option,
        if (sessionId != null) 'sessionId': sessionId,
        if (_option == 'qr' && _qrToken.isNotEmpty) 'qrToken': _qrToken,
        if (_option == 'gps') 'latitude': _lat,
        if (_option == 'gps') 'longitude': _lng,
        if (_option == 'otp' && _otpCtrl.text.trim().length == 4) 'otpCode': _otpCtrl.text.trim(),
      });
      if (!mounted) return;
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) => AttendanceConfirmationScreen(
            status: res['status']?.toString() ?? 'present',
            message: res['message']?.toString() ?? 'Attendance submitted.',
          ),
        ),
      );
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Mark Attendance')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text('Attendance is counted immediately after a valid QR, GPS, or code check.'),
          const SizedBox(height: 12),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'qr', label: Text('1. QR')),
              ButtonSegment(value: 'gps', label: Text('2. GPS')),
              ButtonSegment(value: 'otp', label: Text('3. Code')),
            ],
            selected: {_option},
            onSelectionChanged: (v) => setState(() {
              _option = v.first;
              _error = null;
            }),
          ),
          const SizedBox(height: 14),

          // Option 1: Live QR Scanner
          if (_option == 'qr') ...[
            ClipRRect(
              borderRadius: BorderRadius.circular(20),
              child: SizedBox(
                height: 220,
                child: MobileScanner(
                  onDetect: (capture) {
                    final code = capture.barcodes.firstOrNull?.rawValue;
                    if (code != null && code.startsWith('BECQR:')) {
                      setState(() => _qrToken = code);
                    }
                  },
                ),
              ),
            ),
            const SizedBox(height: 10),
            Card(
              child: ListTile(
                title: Text(_qrToken.isNotEmpty ? 'Step 1: QR Captured ✓' : 'Step 1: Point camera at classroom QR'),
                subtitle: const Text('QR not working? Switch to Option 2 (GPS)'),
                trailing: TextButton(
                  onPressed: () => setState(() => _option = 'gps'),
                  child: const Text('Option 2 →'),
                ),
              ),
            ),
          ],

          // Option 2: GPS Scan
          if (_option == 'gps')
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(
                  children: [
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.my_location, color: BecColors.primaryBlue),
                      title: const Text('Step 1: Scan Classroom GPS (80m)', style: TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text(_gpsMessage),
                      trailing: ElevatedButton(onPressed: _fetchGps, child: const Text('Scan GPS')),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: () => setState(() => _option = 'otp'),
                        child: const Text('GPS not working? Use Option 3 (4-Digit Code) →'),
                      ),
                    ),
                  ],
                ),
              ),
            ),

          // Option 3: 4-Digit Code
          if (_option == 'otp')
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text('Step 1: Enter 4-Digit Attendance Code', style: TextStyle(fontWeight: FontWeight.w800)),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _otpCtrl,
                      maxLength: 4,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(labelText: '4-Digit Code'),
                    ),
                  ],
                ),
              ),
            ),

          const SizedBox(height: 12),

          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (_error != null)
                    Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Text(_error!, style: const TextStyle(color: BecColors.alertRed, fontWeight: FontWeight.w700)),
                    ),
                  ElevatedButton(
                    onPressed: _submitting ? null : _submit,
                    child: Text(_submitting ? 'Submitting...' : 'Mark Present'),
                  ),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class AttendanceConfirmationScreen extends StatelessWidget {
  final String status;
  final String message;
  const AttendanceConfirmationScreen({super.key, required this.status, required this.message});

  @override
  Widget build(BuildContext context) {
    final ok = status == 'present';
    return Scaffold(
      appBar: AppBar(title: const Text('Attendance Confirmation')),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(
                    ok ? Icons.check_circle : Icons.pending_actions,
                    size: 64,
                    color: ok ? BecColors.safeGreen : BecColors.primaryBlue,
                  ),
                  const SizedBox(height: 16),
                  Text(
                    ok ? 'Attendance Marked Present' : 'Submitted for Faculty Review',
                    style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900),
                  ),
                  const SizedBox(height: 8),
                  Text(message, textAlign: TextAlign.center),
                  const SizedBox(height: 20),
                  ElevatedButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text('Back to Dashboard'),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
