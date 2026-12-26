import 'package:flutter_test/flutter_test.dart';
import 'package:munaxa_mobile/data/academics/academics_api.dart';

void main() {
  test(
    'grade report lists its semesters in the school order, with exam marks',
    () {
      final report = GradeReport.fromJson({
        'overallPercent': 88.3,
        'subjects': [
          {
            'subject': 'Arabic',
            'averagePercent': 88.33,
            'count': 2,
            'totalScore': 53,
            'totalMax': 60,
            'marks': [
              {
                'assessment': 'First month exam',
                'examKind': 'FIRST_MONTH',
                'semesterId': 's2',
                'semesterName': 'Second semester',
                'semesterSequence': 2,
                'score': 18,
                'maxScore': 20,
              },
              {
                'assessment': 'Final exam',
                'examKind': 'FINAL',
                'semesterId': 's1',
                'semesterName': 'First semester',
                'semesterSequence': 1,
                'score': 35,
                'maxScore': 40,
              },
            ],
          },
        ],
      });
      expect(report.semesters.map((x) => x.name), [
        'First semester',
        'Second semester',
      ]);
      final arabic = report.subjects.single;
      expect(arabic.totalScore, 53);
      expect(arabic.totalMax, 60);
      expect(arabic.marks.first.examKind, 'FIRST_MONTH');
    },
  );

  test('an older server without marks still reads', () {
    final report = GradeReport.fromJson({
      'overallPercent': 70,
      'subjects': [
        {'subject': 'Science', 'averagePercent': 70, 'count': 1},
      ],
    });
    expect(report.semesters, isEmpty);
    expect(report.subjects.single.marks, isEmpty);
    expect(report.subjects.single.totalScore, isNull);
  });
}
