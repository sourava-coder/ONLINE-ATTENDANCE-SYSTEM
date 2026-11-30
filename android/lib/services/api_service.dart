import 'dart:convert';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;

class BecApiService {
  BecApiService._();
  static final BecApiService instance = BecApiService._();

  // Pass via: flutter build apk --dart-define=API_BASE_URL=https://your-server.example.com
  static const String baseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3000',
  );

  final FlutterSecureStorage _storage = const FlutterSecureStorage();
  String? _token;
  Map<String, dynamic>? currentUser;

  Future<bool> hasInternet() async {
    final res = await Connectivity().checkConnectivity();
    return !res.contains(ConnectivityResult.none);
  }

  Future<void> restoreSession() async {
    _token = await _storage.read(key: 'bec_access_token');
    if (_token != null) {
      try {
        final me = await get('/api/auth/me');
        currentUser = me['user'] as Map<String, dynamic>?;
      } catch (_) {
        await logout();
      }
    }
  }

  Future<Map<String, dynamic>> login(String identifier, String password, String role) async {
    if (!await hasInternet()) {
      throw Exception('No internet connection. Please reconnect to sign in.');
    }
    final res = await http.post(
      Uri.parse('$baseUrl/api/auth/login'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({'identifier': identifier, 'password': password, 'role': role}),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) {
      throw Exception(body['error'] ?? 'Login failed');
    }
    _token = body['token'] as String;
    currentUser = body['user'] as Map<String, dynamic>;
    await _storage.write(key: 'bec_access_token', value: _token);
    return currentUser!;
  }

  Future<void> logout() async {
    _token = null;
    currentUser = null;
    await _storage.delete(key: 'bec_access_token');
  }

  Map<String, String> _headers() => {
        'Content-Type': 'application/json',
        if (_token != null) 'Authorization': 'Bearer $_token',
      };

  Future<Map<String, dynamic>> get(String path) async {
    final res = await http.get(Uri.parse('$baseUrl$path'), headers: _headers());
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) throw Exception(body['error'] ?? 'Request failed');
    return body;
  }

  Future<Map<String, dynamic>> post(String path, Map<String, dynamic> payload) async {
    final res = await http.post(
      Uri.parse('$baseUrl$path'),
      headers: _headers(),
      body: jsonEncode(payload),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) throw Exception(body['error'] ?? 'Request failed');
    return body;
  }

  Future<Map<String, dynamic>> patch(String path, Map<String, dynamic> payload) async {
    final res = await http.patch(
      Uri.parse('$baseUrl$path'),
      headers: _headers(),
      body: jsonEncode(payload),
    );
    final body = jsonDecode(res.body) as Map<String, dynamic>;
    if (res.statusCode >= 400) throw Exception(body['error'] ?? 'Request failed');
    return body;
  }

}
