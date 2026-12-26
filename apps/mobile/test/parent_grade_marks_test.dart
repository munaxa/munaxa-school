import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/data/parent_portal/parent_portal_api.dart';
import 'package:munaxa_mobile/features/parent_portal/parent_grades_screen.dart';

void main() {
  _rules();
  test('a mark reads its score, maximum and semester as the school sends them', () {
    final m = GradeMark.fromJson({
      'subject': 'Mathematics',
      'assessment': 'Final exam',
      'score': '37.00',
      'maxScore': '40.00',
      'semesterId': 'sem1',
      'semester': {'name': 'First semester', 'sequence': 1},
      'createdAt': '2026-12-20T08:00:00Z',
    });
    expect(m.score, 37);
    expect(m.maxScore, 40);
    expect(m.percent, closeTo(92.5, 0.001));
    expect(m.semesterName, 'First semester');
    expect(m.semesterSequence, 1);
  });

  test('a mark without the semester still reads, and a zero maximum gives 0%', () {
    final m = GradeMark.fromJson({
      'subject': 'Art',
      'assessment': 'Participation',
      'score': 5,
      'maxScore': 0,
      'semesterId': null,
    });
    expect(m.semesterName, isNull);
    expect(m.percent, 0);
  });
}

GradeMark _m(String kind, double score, double max) => GradeMark(
      subject: 'Math',
      assessment: kind,
      score: score,
      maxScore: max,
      semesterId: 's1',
      examKind: kind == 'named' ? null : kind,
      semesterName: null,
      semesterSequence: null,
      createdAt: null,
    );

void _rules() {
  test('the school exams add up, like the grade report', () {
    expect(subjectPercent([_m('FIRST_MONTH', 18, 20), _m('FINAL', 35, 40)]), closeTo(88.333, 0.01));
  });
  test('freely named marks take their average percentage', () {
    expect(subjectPercent([_m('named', 18, 20), _m('FINAL', 20, 40)]), closeTo(70, 0.01));
  });
}
