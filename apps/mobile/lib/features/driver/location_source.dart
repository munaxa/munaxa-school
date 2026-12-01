import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';

import '../../data/bus/bus_api.dart';

/// Whether the phone can share its location.
enum LocationAccess { granted, denied, deniedForever, serviceOff }

/// The driver phone's location. The real one uses the phone's GPS; tests use a fake.
abstract class LocationSource {
  Future<LocationAccess> check();
  Future<LocationAccess> request();

  /// Positions about every 10 seconds, until [stop]. On Android a notification stays visible
  /// while sharing ("Sharing the bus location with families"), which also keeps it running
  /// with the screen off.
  Stream<TripPoint> start({required String notificationTitle, required String notificationText});
  Future<void> stop();
  Future<void> openSettings();
}

final locationSourceProvider = Provider<LocationSource>((ref) => GeolocatorLocationSource());

class GeolocatorLocationSource implements LocationSource {
  StreamSubscription<Position>? _sub;
  StreamController<TripPoint>? _out;

  LocationAccess _map(LocationPermission p) => switch (p) {
    LocationPermission.always || LocationPermission.whileInUse => LocationAccess.granted,
    LocationPermission.deniedForever => LocationAccess.deniedForever,
    _ => LocationAccess.denied,
  };

  @override
  Future<LocationAccess> check() async {
    if (!await Geolocator.isLocationServiceEnabled()) return LocationAccess.serviceOff;
    return _map(await Geolocator.checkPermission());
  }

  @override
  Future<LocationAccess> request() async {
    if (!await Geolocator.isLocationServiceEnabled()) return LocationAccess.serviceOff;
    var p = await Geolocator.checkPermission();
    if (p == LocationPermission.denied) p = await Geolocator.requestPermission();
    return _map(p);
  }

  @override
  Stream<TripPoint> start({required String notificationTitle, required String notificationText}) {
    _out?.close();
    final out = StreamController<TripPoint>();
    _out = out;
    final LocationSettings settings;
    if (defaultTargetPlatform == TargetPlatform.android) {
      settings = AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 0,
        intervalDuration: const Duration(seconds: 10),
        foregroundNotificationConfig: ForegroundNotificationConfig(
          notificationTitle: notificationTitle,
          notificationText: notificationText,
          enableWakeLock: true,
          setOngoing: true,
        ),
      );
    } else if (defaultTargetPlatform == TargetPlatform.iOS) {
      settings = AppleSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 10,
        activityType: ActivityType.automotiveNavigation,
        pauseLocationUpdatesAutomatically: false,
        allowBackgroundLocationUpdates: true,
        showBackgroundLocationIndicator: true,
      );
    } else {
      settings = const LocationSettings(accuracy: LocationAccuracy.high);
    }
    _sub = Geolocator.getPositionStream(locationSettings: settings).listen(
      (p) => out.add(
        TripPoint(
          lat: p.latitude,
          lng: p.longitude,
          at: p.timestamp,
          accuracy: p.accuracy,
          speed: p.speed,
          heading: p.heading,
        ),
      ),
      onError: out.addError,
    );
    return out.stream;
  }

  @override
  Future<void> stop() async {
    await _sub?.cancel();
    _sub = null;
    await _out?.close();
    _out = null;
  }

  @override
  Future<void> openSettings() async {
    await Geolocator.openAppSettings();
  }
}
