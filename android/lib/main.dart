import 'package:flutter/material.dart';
import 'theme/bec_theme.dart';
import 'screens/auth_and_splash.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Uncomment after placing android/app/google-services.json for FCM Push Notifications:
  // await Firebase.initializeApp();
  // await FirebaseMessaging.instance.requestPermission();
  runApp(const BecAttendanceApp());
}

class BecAttendanceApp extends StatelessWidget {
  const BecAttendanceApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'College Attendance System',
      debugShowCheckedModeBanner: false,
      theme: buildBecTheme(),
      home: const SplashScreen(),
    );
  }
}
