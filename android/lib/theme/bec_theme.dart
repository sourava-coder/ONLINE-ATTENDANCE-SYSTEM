import 'package:flutter/material.dart';

class BecColors {
  static const Color primaryBlue = Color(0xFF087CF0);
  static const Color deepBlue = Color(0xFF0066D9);
  static const Color cyan = Color(0xFF19C9F4);
  static const Color skyBg = Color(0xFFEAF7FF);
  static const Color cardWhite = Color(0xFFFFFFFF);
  static const Color navyText = Color(0xFF12365A);
  static const Color mutedText = Color(0xFF71859B);
  static const Color safeGreen = Color(0xFF12C98B);
  static const Color alertRed = Color(0xFFFF5364);
  static const Color borderIce = Color(0xFFDCEEFF);
}

ThemeData buildBecTheme() {
  return ThemeData(
    useMaterial3: true,
    scaffoldBackgroundColor: BecColors.skyBg,
    colorScheme: ColorScheme.fromSeed(
      seedColor: BecColors.primaryBlue,
      primary: BecColors.primaryBlue,
      secondary: BecColors.cyan,
      surface: BecColors.cardWhite,
      error: BecColors.alertRed,
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: BecColors.primaryBlue,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: BecColors.cardWhite,
      elevation: 0,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: const BorderSide(color: BecColors.borderIce),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: BecColors.primaryBlue,
        foregroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        padding: const EdgeInsets.symmetric(vertical: 15, horizontal: 20),
        textStyle: const TextStyle(fontWeight: FontWeight.w800, fontSize: 14),
      ),
    ),
  );
}
