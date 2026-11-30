import 'dart:async';
import 'package:flutter/material.dart';
import '../services/api_service.dart';
import '../theme/bec_theme.dart';
import 'attendance_flow_screens.dart';
import 'auth_and_splash.dart';

class StudentDashboardScreen extends StatefulWidget {
  const StudentDashboardScreen({super.key});

  @override
  State<StudentDashboardScreen> createState() => _StudentDashboardScreenState();
}

class _StudentDashboardScreenState extends State<StudentDashboardScreen> {
  Map<String, dynamic>? _dashboard;
  List<dynamic> _logs = [];
  List<dynamic> _notifications = [];
  int _tabIndex = 0;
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
      final dash = await BecApiService.instance.get('/api/student/dashboard');
      final logs = await BecApiService.instance.get('/api/student/logs');
      final notifs = await BecApiService.instance.get('/api/auth/notifications');
      if (mounted) {
        setState(() {
          _dashboard = dash;
          _logs = logs['logs'] as List<dynamic>;
          _notifications = notifs['notifications'] as List<dynamic>;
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

  void _openScanner() {
    final active = (_dashboard?['activeSessions'] as List<dynamic>? ?? []);
    Navigator.of(context)
        .push(MaterialPageRoute(builder: (_) => QrScannerAndVerifyScreen(activeSessions: active)))
        .then((_) => _load());
  }

  @override
  Widget build(BuildContext context) {
    final profile = _dashboard?['profile'] as Map<String, dynamic>?;
    final summary = _dashboard?['summary'] as Map<String, dynamic>?;
    final settings = _dashboard?['settings'] as Map<String, dynamic>?;
    final subjects = _dashboard?['subjects'] as List<dynamic>? ?? [];
    final threshold = settings?['min_attendance_percentage'] ?? 75;

    return Scaffold(
      appBar: AppBar(
        title: const Text('BEC Attendance', style: TextStyle(fontWeight: FontWeight.w800)),
        actions: [
          IconButton(
            icon: const Icon(Icons.notifications_outlined),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => NotificationsScreen(notifications: _notifications)),
            ),
          ),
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
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
                children: [
                  // Hero Card matching the reference screenshot
                  Container(
                    padding: const EdgeInsets.all(20),
                    decoration: BoxDecoration(
                      borderRadius: BorderRadius.circular(28),
                      gradient: const LinearGradient(
                        colors: [BecColors.primaryBlue, BecColors.deepBlue],
                        begin: Alignment.topLeft,
                        end: Alignment.bottomRight,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'STUDENT PORTAL · GPS ON TRACK (80m RANGE)',
                          style: TextStyle(color: Color(0xFFB6E9FF), fontSize: 11, fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 10),
                        Text(
                          'Hi, ${(profile?['fullName'] ?? 'Student').toString().split(' ').first} 👋',
                          style: const TextStyle(color: Colors.white, fontSize: 28, fontWeight: FontWeight.w900),
                        ),
                        Text(
                          '${profile?['departmentName'] ?? ''} · ${profile?['sectionName'] ?? ''}',
                          style: const TextStyle(color: Colors.white70, fontSize: 13),
                        ),
                        const SizedBox(height: 16),
                        ElevatedButton.icon(
                          style: ElevatedButton.styleFrom(
                            backgroundColor: Colors.white,
                            foregroundColor: BecColors.navyText,
                          ),
                          onPressed: _openScanner,
                          icon: const Icon(Icons.camera_alt, color: BecColors.primaryBlue),
                          label: const Text('INSTANT ATTENDANCE · SCAN QR CODE'),
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),

                  // Red Shortage Warning Card
                  if (summary != null && summary['examEligible'] == false)
                    Container(
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: const Color(0xFFFFF4F5),
                        borderRadius: BorderRadius.circular(22),
                        border: Border.all(color: BecColors.alertRed.withOpacity(0.5), width: 1.5),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Mandatory Attendance Shortage Alert (<$threshold%)',
                            style: const TextStyle(
                              color: Color(0xFFA81424),
                              fontWeight: FontWeight.w900,
                              fontSize: 15,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            'Your cumulative attendance is ${summary['overallPercentage']}%, below the required $threshold% threshold.',
                            style: const TextStyle(color: Color(0xFFB82030), fontSize: 13),
                          ),
                        ],
                      ),
                    ),
                  const SizedBox(height: 14),

                  // Segmented Tabs: Overview, Subjects, Logs, Profile
                  SegmentedButton<int>(
                    segments: const [
                      ButtonSegment(value: 0, label: Text('Overview')),
                      ButtonSegment(value: 1, label: Text('Subjects')),
                      ButtonSegment(value: 2, label: Text('Logs')),
                      ButtonSegment(value: 3, label: Text('Profile')),
                    ],
                    selected: {_tabIndex},
                    onSelectionChanged: (v) => setState(() => _tabIndex = v.first),
                  ),
                  const SizedBox(height: 14),

                  if (_tabIndex == 0 || _tabIndex == 1) ...[
                    if (_tabIndex == 0 && summary != null) ...[
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(18),
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text('TOTAL ATTENDANCE', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: BecColors.mutedText)),
                                  Text(
                                    '${summary['overallPercentage']}%',
                                    style: TextStyle(
                                      fontSize: 36,
                                      fontWeight: FontWeight.w900,
                                      color: summary['examEligible'] == true ? BecColors.safeGreen : BecColors.alertRed,
                                    ),
                                  ),
                                ],
                              ),
                              Column(
                                crossAxisAlignment: CrossAxisAlignment.end,
                                children: [
                                  Text('${summary['totalAttended']} / ${summary['totalConducted']} classes',
                                      style: const TextStyle(fontWeight: FontWeight.w800, color: BecColors.navyText)),
                                  Text('Missed: ${summary['totalMissed']}',
                                      style: const TextStyle(color: BecColors.mutedText, fontSize: 12)),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 12),
                    ],
                    ...subjects.map((sub) {
                      final safe = sub['status'] == 'safe';
                      return Card(
                        color: safe ? const Color(0xFFF3FCF8) : const Color(0xFFFFF8F8),
                        margin: const EdgeInsets.only(bottom: 10),
                        child: ListTile(
                          title: Text('${sub['subjectCode']} · ${sub['subjectName']}',
                              style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14)),
                          subtitle: Text(
                              'Attended: ${sub['attended']} / ${sub['conducted']} · Faculty: ${sub['facultyName']}'),
                          trailing: Text(
                            '${sub['percentage']}%',
                            style: TextStyle(
                              fontWeight: FontWeight.w900,
                              fontSize: 16,
                              color: safe ? BecColors.safeGreen : BecColors.alertRed,
                            ),
                          ),
                          onTap: () => Navigator.of(context).push(
                            MaterialPageRoute(builder: (_) => SubjectDetailsScreen(subject: sub)),
                          ),
                        ),
                      );
                    }),
                  ],

                  if (_tabIndex == 2)
                    ..._logs.map((log) => Card(
                          margin: const EdgeInsets.only(bottom: 8),
                          child: ListTile(
                            title: Text('${log['subjectCode']} · ${log['subjectName']}',
                                style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13)),
                            subtitle: Text('${log['markedAt']} · GPS: ${log['gpsVerified'] ? 'OK' : 'Review'}'),
                            trailing: Text(
                              log['status'].toString().toUpperCase(),
                              style: TextStyle(
                                fontWeight: FontWeight.w800,
                                color: log['status'] == 'present' ? BecColors.safeGreen : BecColors.alertRed,
                              ),
                            ),
                          ),
                        )),

                  if (_tabIndex == 3 && profile != null)
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(18),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(profile['fullName'] ?? '', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                            const SizedBox(height: 6),
                            Text('Email: ${profile['email']}'),
                            Text('Roll: ${profile['rollNumber']} · ID: ${profile['studentCode']}'),
                            Text('Department: ${profile['departmentName']} (${profile['sectionName']})'),
                            Text('Biometric Face Enrolled: ${profile['faceEnrolled'] == true ? 'Yes' : 'No'}'),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ),
      bottomSheet: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(12),
        color: Colors.white,
        child: ElevatedButton.icon(
          onPressed: _openScanner,
          icon: const Icon(Icons.qr_code_scanner),
          label: const Text('SCAN ATTENDANCE QR'),
        ),
      ),
    );
  }
}

class SubjectDetailsScreen extends StatelessWidget {
  final Map<String, dynamic> subject;
  const SubjectDetailsScreen({super.key, required this.subject});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text('${subject['subjectCode']} Details')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Card(
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(subject['subjectName'] ?? '', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900)),
                const SizedBox(height: 8),
                Text('Faculty: ${subject['facultyName']}'),
                Text('Type: ${subject['subjectType']}'),
                const Divider(height: 24),
                Text('Attended: ${subject['attended']} / ${subject['conducted']}'),
                Text('Missed: ${subject['missed']}'),
                Text('Percentage: ${subject['percentage']}%', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class NotificationsScreen extends StatelessWidget {
  final List<dynamic> notifications;
  const NotificationsScreen({super.key, required this.notifications});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Notifications')),
      body: ListView.builder(
        padding: const EdgeInsets.all(16),
        itemCount: notifications.length,
        itemBuilder: (_, i) {
          final n = notifications[i];
          return Card(
            margin: const EdgeInsets.only(bottom: 10),
            child: ListTile(
              title: Text(n['title'] ?? '', style: const TextStyle(fontWeight: FontWeight.w800)),
              subtitle: Text(n['message'] ?? ''),
            ),
          );
        },
      ),
    );
  }
}
