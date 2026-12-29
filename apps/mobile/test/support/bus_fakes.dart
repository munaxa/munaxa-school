import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:munaxa_mobile/data/auth/token_storage.dart';
import 'package:munaxa_mobile/data/bus/bus_api.dart';
import 'package:munaxa_mobile/features/auth/auth_providers.dart';
import 'package:munaxa_mobile/features/bus/bus_map.dart';
import 'package:munaxa_mobile/features/driver/location_source.dart';
import 'package:munaxa_mobile/features/settings/locale_controller.dart';

class EmptyTokenStorage implements TokenStorage {
  @override
  Future<String?> readAccess() async => null;
  @override
  Future<String?> readRefresh() async => null;
  @override
  Future<void> save({required String access, required String refresh}) async {}
  @override
  Future<void> clear() async {}
}

class FixedLocale extends LocaleController {
  FixedLocale(this.code);
  final String code;
  @override
  Locale build() => Locale(code);
}

/// A fake School API for the bus endpoints. Each handler returns (status, body).
class FakeBusSchool extends Interceptor {
  FakeBusSchool(this.routes);

  final Map<String, (int, Object?) Function(RequestOptions)> routes;
  final List<RequestOptions> requests = [];

  @override
  void onRequest(RequestOptions options, RequestInterceptorHandler handler) {
    requests.add(options);
    final route = routes[options.path];
    final (status, body) = route == null ? (404, null) : route(options);
    final response = Response(requestOptions: options, statusCode: status, data: body);
    if (status >= 400) {
      handler.reject(
        DioException(
          requestOptions: options,
          response: response,
          type: DioExceptionType.badResponse,
        ),
      );
    } else {
      handler.resolve(response);
    }
  }
}

/// A phone location the test drives by hand.
class FakeLocation implements LocationSource {
  FakeLocation({this.access = LocationAccess.granted});

  LocationAccess access;
  StreamController<TripPoint>? controller;
  bool stopped = false;

  void emit(TripPoint p) => controller?.add(p);

  @override
  Future<LocationAccess> check() async => access;
  @override
  Future<LocationAccess> request() async => access;
  @override
  Stream<TripPoint> start({required String notificationTitle, required String notificationText}) {
    controller = StreamController<TripPoint>();
    stopped = false;
    return controller!.stream;
  }

  @override
  Future<void> stop() async {
    stopped = true;
    await controller?.close();
  }

  @override
  Future<void> openSettings() async {}
}

List<Override> busOverrides(FakeBusSchool fake, {String lang = 'en', LocationSource? location}) {
  final dio = Dio(BaseOptions(baseUrl: 'http://school.test/api/v1'))..interceptors.add(fake);
  return [
    tokenStorageProvider.overrideWithValue(EmptyTokenStorage()),
    localeProvider.overrideWith(() => FixedLocale(lang)),
    dioProvider.overrideWithValue(dio),
    busMapBuilderProvider.overrideWithValue((context, data) => SampleBusMap(data: data)),
    if (location != null) locationSourceProvider.overrideWithValue(location),
  ];
}

Map<String, dynamic> familyView({DateTime? at, bool fresh = true, bool trip = true}) => {
  'assigned': true,
  'route': {'name': 'North Amman', 'round1Time': '06:45', 'round2Time': '13:30'},
  'tripRound': 1,
  'stop': {'name': 'Gate 3, Khalda', 'lat': 31.985, 'lng': 35.84, 'pickupTime': '07:05'},
  'buses': [
    {
      'plateNumber': '21-48213',
      'label': 'Bus 7',
      'trip': trip
          ? {
              'tripId': 't1',
              'tripRound': 1,
              'startedAt': DateTime.now()
                  .subtract(const Duration(minutes: 14))
                  .toUtc()
                  .toIso8601String(),
              'position': {
                'lat': 31.9712,
                'lng': 35.8628,
                'heading': 300,
                'at': (at ?? DateTime.now().subtract(const Duration(seconds: 8)))
                    .toUtc()
                    .toIso8601String(),
                'fresh': fresh,
              },
              // The road from the bus to this family's stop only ([lng, lat]).
              'road': [
                [35.8628, 31.9712],
                [35.8601, 31.9731],
                [35.8566, 31.9738],
                [35.8541, 31.9766],
                [35.8512, 31.9779],
                [35.8489, 31.9808],
                [35.8452, 31.9817],
                [35.8431, 31.9838],
                [35.84, 31.985],
              ],
            }
          : null,
    },
  ],
};

Map<String, dynamic> driverHome({Map<String, dynamic>? trip, int? round = 1}) => {
  'driver': {
    'firstNameEn': 'Khaled',
    'lastNameEn': 'Haddad',
    'firstNameAr': 'خالد',
    'lastNameAr': 'حداد',
  },
  'buses': [
    {
      'id': 'bus-7',
      'plateNumber': '21-48213',
      'label': 'Bus 7',
      'tripRound': round,
      'route': {
        'id': 'r1',
        'name': 'North Amman',
        'morningTime': '06:45',
        'round1Time': '13:30',
        'round2Time': '14:45',
        'stops': [
          {
            'name': 'Gate 3, Khalda',
            'sequence': 1,
            'lat': 31.985,
            'lng': 35.84,
            'pickupTime': '07:05',
          },
          {
            'name': 'Mecca Street',
            'sequence': 2,
            'lat': 31.975,
            'lng': 35.855,
            'pickupTime': '07:12',
          },
          {
            'name': 'Sweifieh Circle',
            'sequence': 3,
            'lat': 31.958,
            'lng': 35.866,
            'pickupTime': '07:20',
          },
          {'name': 'School', 'sequence': 4, 'lat': 31.948, 'lng': 35.88, 'pickupTime': '07:35'},
        ],
      },
      'trip': trip,
      'busyWithOtherDriver': false,
    },
  ],
};

Map<String, dynamic> _rider(
  String id,
  String first,
  String last,
  String firstAr,
  String lastAr,
  int stop, {
  String status = 'waiting',
  bool notRiding = false,
  bool absentToday = false,
}) {
  const stops = ['Gate 3, Khalda', 'Mecca Street', 'Sweifieh Circle'];
  const times = ['07:05', '07:12', '07:20'];
  return {
    'studentId': id,
    'firstNameEn': first,
    'lastNameEn': last,
    'firstNameAr': firstAr,
    'lastNameAr': lastAr,
    'gradeEn': 'Grade 4',
    'gradeAr': 'الصف الرابع',
    'stop': {
      'id': 'stop-$stop',
      'name': stops[stop - 1],
      'sequence': stop,
      'pickupTime': times[stop - 1],
    },
    'status': status,
    'markedAt': null,
    'notRiding': notRiding,
    'absentToday': absentToday,
  };
}

/// The children of trip t1: two stops done, the third next (morning), or all at school.
Map<String, dynamic> tripRiders({int round = 0, bool canMark = true, bool doneFirstStops = true}) {
  final morningDone = round == 0 && doneFirstStops;
  return {
    'trip': {'id': 't1', 'tripRound': round, 'busId': 'bus-7', 'startedAt': '2026-12-27T04:00:00Z'},
    'canMark': canMark,
    'riders': [
      _rider('s1', 'Yazan', 'Odeh', 'يزن', 'عودة', 1, status: morningDone ? 'on' : 'waiting'),
      _rider('s2', 'Maya', 'Saleh', 'مايا', 'صالح', 1, status: morningDone ? 'on' : 'waiting'),
      _rider(
        's3',
        'Rami',
        'Aziz',
        'رامي',
        'عزيز',
        2,
        status: morningDone ? 'not_here' : 'waiting',
        absentToday: round != 0,
      ),
      _rider('s4', 'Noor', 'Hamdan', 'نور', 'حمدان', 2, status: morningDone ? 'on' : 'waiting'),
      _rider('s5', 'Lina', 'Haddad', 'لينا', 'حداد', 3),
      _rider('s6', 'Omar', 'Khalil', 'عمر', 'خليل', 3),
      _rider('s7', 'Sara', 'Nasser', 'سارة', 'ناصر', 3),
      _rider('s8', 'Huda', 'Qasem', 'هدى', 'قاسم', 3, notRiding: true),
    ],
  };
}
