import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// How this phone signs in to the staff apps: with an email, or with the school's organisation and
/// an employee number (staff with no email, owner request 2 Dec 2026; Identity ADR-0015), and
/// which organisation. Not secret: kept so the next sign-in shows the organisation as one line and
/// asks only for the number and password, like a connection setting. Survives sign-out on purpose.
class SignInMemory {
  SignInMemory([FlutterSecureStorage? storage])
    : _storage = storage ?? const FlutterSecureStorage();

  final FlutterSecureStorage _storage;

  static const _byNumberKey = 'munaxa.signInByNumber';
  static const _organizationKey = 'munaxa.signInOrganization';

  Future<({bool byNumber, String organization})> read() async {
    try {
      return (
        byNumber: await _storage.read(key: _byNumberKey) == 'true',
        organization: await _storage.read(key: _organizationKey) ?? '',
      );
    } on Object {
      return (byNumber: false, organization: '');
    }
  }

  Future<void> remember({required bool byNumber, String? organization}) async {
    try {
      await _storage.write(key: _byNumberKey, value: byNumber ? 'true' : 'false');
      if (organization != null && organization.trim().isNotEmpty) {
        await _storage.write(key: _organizationKey, value: organization.trim());
      }
    } on Object {
      // Not kept: the next sign-in asks for the organisation again.
    }
  }
}

/// In memory, for tests and previews.
class MemorySignInMemory implements SignInMemory {
  MemorySignInMemory({this.byNumber = false, this.organization = ''});

  bool byNumber;
  String organization;

  @override
  FlutterSecureStorage get _storage => throw UnimplementedError();

  @override
  Future<({bool byNumber, String organization})> read() async =>
      (byNumber: byNumber, organization: organization);

  @override
  Future<void> remember({required bool byNumber, String? organization}) async {
    this.byNumber = byNumber;
    if (organization != null && organization.trim().isNotEmpty) {
      this.organization = organization.trim();
    }
  }
}
