import 'package:dio/dio.dart';

/// One item of the signed-in person's messages: a school announcement, a class message from a
/// teacher, or a notice about their own child (absence, grades, fees…). The school writes an
/// announcement in English, Arabic or both; [titleFor]/[bodyFor] give the reader's language and
/// fall back to the other one.
class AppNotification {
  const AppNotification({
    required this.id,
    required this.title,
    required this.body,
    required this.read,
    this.category,
    this.titleEn,
    this.titleAr,
    this.bodyEn,
    this.bodyAr,
    this.createdAt,
    this.announcementId,
  });

  final String id;
  final String title;
  final String body;
  final bool read;
  final String? category;
  final String? titleEn;
  final String? titleAr;
  final String? bodyEn;
  final String? bodyAr;
  final DateTime? createdAt;
  final String? announcementId;

  /// Whether this came from the school or a teacher (rather than a notice about a child).
  bool get isAnnouncement => category == 'ANNOUNCEMENT' || announcementId != null;

  String titleFor(String lang) => _pick(lang == 'ar' ? titleAr : null, title);

  String bodyFor(String lang) => _pick(lang == 'ar' ? bodyAr : null, body);

  static String _pick(String? preferred, String fallback) =>
      (preferred != null && preferred.trim().isNotEmpty) ? preferred : fallback;

  AppNotification markedRead() => AppNotification(
        id: id,
        title: title,
        body: body,
        read: true,
        category: category,
        titleEn: titleEn,
        titleAr: titleAr,
        bodyEn: bodyEn,
        bodyAr: bodyAr,
        createdAt: createdAt,
        announcementId: announcementId,
      );

  factory AppNotification.fromJson(Map<String, dynamic> json) => AppNotification(
        id: json['id'] as String,
        title: json['title'] as String,
        body: json['body'] as String,
        read: json['readAt'] != null,
        category: json['category'] as String?,
        titleEn: json['titleEn'] as String?,
        titleAr: json['titleAr'] as String?,
        bodyEn: json['bodyEn'] as String?,
        bodyAr: json['bodyAr'] as String?,
        createdAt: DateTime.tryParse(json['createdAt'] as String? ?? '')?.toLocal(),
        announcementId: json['announcementId'] as String?,
      );
}

/// The in-app notification center + FCM device registration for mobile clients.
class NotificationsApi {
  NotificationsApi(this._dio);

  final Dio _dio;

  Future<List<AppNotification>> myNotifications() async {
    final res = await _dio.get<List<dynamic>>(
      '/notifications/me',
      queryParameters: {'limit': 100},
    );
    return (res.data ?? []).cast<Map<String, dynamic>>().map(AppNotification.fromJson).toList();
  }

  Future<int> unreadCount() async {
    final res = await _dio.get<Map<String, dynamic>>('/notifications/me/unread-count');
    return (res.data?['count'] as num?)?.toInt() ?? 0;
  }

  Future<void> markRead(String id) async {
    await _dio.post<Map<String, dynamic>>('/notifications/$id/read');
  }

  Future<void> markAllRead() async {
    await _dio.post<Map<String, dynamic>>('/notifications/read-all');
  }

  /// [platform] is `ANDROID` or `IOS`; [language] (`en`/`ar`) is the language pushes arrive in.
  Future<void> registerDevice(String token, String platform, {String? language}) async {
    await _dio.post<Map<String, dynamic>>(
      '/notifications/devices',
      data: {'token': token, 'platform': platform, if (language != null) 'language': language},
    );
  }

  /// Sign-out: this phone stops getting the person's notifications.
  Future<void> removeDevice(String token) async {
    await _dio.delete<void>('/notifications/devices/${Uri.encodeComponent(token)}');
  }
}
