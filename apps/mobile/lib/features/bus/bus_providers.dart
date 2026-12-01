import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/bus/bus_api.dart';
import '../auth/auth_providers.dart';

/// The live-bus API client (shares the authenticated Dio instance).
final busApiProvider = Provider<BusApi>((ref) => BusApi(ref.watch(dioProvider)));

/// How often an open bus screen asks for a new position (the driver sends one every ~10 s).
const busRefreshInterval = Duration(seconds: 10);
