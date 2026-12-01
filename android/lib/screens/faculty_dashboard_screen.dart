import 'dart:async';
import 'package:flutter/material.dart';
import 'package:qr_flutter/qr_flutter.dart';
import '../services/api_service.dart';
import '../theme/bec_theme.dart';
import 'auth_and_splash.dart';

class FacultyDashboardScreen extends StatefulWidget {
  const FacultyDashboardScreen({super.key});

  @override
  State<FacultyDashboardScreen> createState() => _FacultyDashboardScreenState();
}

class _FacultyDashboardScreenState extends State<FacultyDashboardScreen> {
  Map<String, dynamic>? _data;
  bool _loading = true;
  bool _refreshing = false;
  Timer? _refreshTimer;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _refreshTimer?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    if (_refreshing) return;
    _refreshing = true;
    try {
      final res = await BecApiService.instance.get('/api/faculty/dashboard');
      if (mounted) {
        setState(() {
          _data = res;
          _loading = false;
        });
      }
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    } finally {
      _refreshing = false;
      if (mounted) {
        _refreshTimer?.cancel();
        _refreshTimer = Timer(const Duration(seconds: 10), _load);
      }
    }
  }

  Future<void> _startSession(Map<String, dynamic> assignment) async {
    await BecApiService.instance.post('/api/faculty/sessions/start', {
      'subjectId': assignment['subjectId'],
      'sectionId': assignment['sectionId'],
      'classroomId': assignment['classroomId'],
    });
    await _load();
  }

  Future<void> _stopSession(int sessionId) async {
    await BecApiService.instance.post('/api/faculty/sessions/$sessionId/stop', {});
    await _load();
  }

  @override
  Widget build(BuildContext context) {
    final live = _data?['liveSession'] as Map<String, dynamic>?;
    final assignments = _data?['assignments'] as List<dynamic>? ?? [];

    return Scaffold(
      appBar: AppBar(
        title: const Text('Faculty Portal', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(icon: const Icon(Icons.refresh), onPressed: _load),
          IconButton(
            icon: const Icon(Icons.logout),
            onPressed: () async {
              await BecApiService.instance.logout();
              if (!mounted) return;
              Navigator.of(context).pushReplacement(
                MaterialPageRoute(builder: (_) => const LoginScreen()),
              );
            },
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                if (live != null) ...[
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(20),
                      child: Column(
                        children: [
                          Text(
                            '${live['session']['subjectCode']} — ${live['session']['subjectName']}',
                            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w900),
                          ),
                          const SizedBox(height: 12),
                          QrImageView(
                            data: live['session']['currentQrToken'].toString(),
                            size: 210,
                          ),
                          const SizedBox(height: 10),
                          Text(
                            '4-Digit Code: ${live['session']['currentOtp']}',
                            style: const TextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w900,
                              color: BecColors.deepBlue,
                              letterSpacing: 4,
                            ),
                          ),
                          const SizedBox(height: 14),
                          ElevatedButton(
                            style: ElevatedButton.styleFrom(backgroundColor: BecColors.alertRed),
                            onPressed: () => _stopSession(live['session']['id'] as int),
                            child: const Text('STOP ATTENDANCE'),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  const Text('Live Attendance Roster', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16)),
                  const SizedBox(height: 8),
                  ...(live['roster'] as List<dynamic>).map((r) => Card(
                        margin: const EdgeInsets.only(bottom: 8),
                        child: ListTile(
                          title: Text('${r['fullName']} (${r['rollNumber']})',
                              style: const TextStyle(fontWeight: FontWeight.w700)),
                          subtitle: Text(
                            'Method: ${r['method'] ?? 'Not marked'} · QR: ${r['qrVerified'] ? 'Verified' : 'Not used'}',
                          ),
                          trailing: Text(
                            r['status'].toString().toUpperCase(),
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              color: r['status'] == 'present' ? BecColors.safeGreen : BecColors.alertRed,
                            ),
                          ),
                        ),
                      )),
                ] else ...[
                  const Text('Assigned Classes — Tap to Start Attendance',
                      style: TextStyle(fontWeight: FontWeight.w800, fontSize: 15)),
                  const SizedBox(height: 10),
                  ...assignments.map((a) => Card(
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          title: Text('${a['subjectCode']} · ${a['subjectName']}',
                              style: const TextStyle(fontWeight: FontWeight.w800)),
                          subtitle: Text('${a['sectionName']} · ${a['classroomName']} · ${a['dayOfWeek']} ${a['startTime']}'),
                          trailing: ElevatedButton(
                            onPressed: () => _startSession(a as Map<String, dynamic>),
                            child: const Text('START'),
                          ),
                        ),
                      )),
                ],
              ],
            ),
    );
  }
}
