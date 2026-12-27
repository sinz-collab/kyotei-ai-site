const fs = require("fs");
const assert = require("assert");

const app = fs.readFileSync("app.js", "utf8");
const styles = fs.readFileSync("styles.css", "utf8");
const index = fs.readFileSync("index.html", "utf8");

assert.match(app, /recent_course_6m/);
assert.match(app, /Number\(stats\.course\) === displayedCourse\(b\)/);
assert.match(app, /1着率/);
assert.match(app, /2連対率/);
assert.match(app, /3連対率/);
assert.match(app, /平均ST/);
assert.match(app, /判定不可/);
assert.match(app, /直近6か月・コース別成績/);
assert.match(app, /同級別・同コース平均と比較した5段階評価/);
assert.match(app, /10走未満や比較データ不足の場合は判定・強調しません/);
assert.match(app, /course-six-month-grid/);
assert.match(app, /コース別決まり手/);
assert.match(app, /aptitude_score/);
assert.match(app, /score >= 60/);
assert.match(app, /score >= 53/);
assert.match(app, /score >= 47/);
assert.match(app, /score >= 40/);
assert.match(app, /やや得意/);
assert.match(app, /やや苦手/);
assert.match(app, /aptitude\.score\.toFixed\(1\)/);
assert.match(app, /comparison_mean/);
assert.match(app, /\(rate - mean\) \* 100 >= 5/);
assert.match(app, /num\(stats\?\.starts, 0\) >= 10/);
assert.match(app, /num\(stats\?\.comparison_size, 0\) >= 10/);
assert.match(app, /recent_course_6m_by_course/);
assert.match(app, /displayedCourse/);
assert.match(app, /"course-six-month": \(\) => renderCourseSixMonthCards\(race\(\)\)/);
assert.doesNotMatch(app, /course_top3_diff.*コース適性/);
const compareBody = app.slice(app.indexOf("function renderCompare()"), app.indexOf("function tableFromRows"));
assert.doesNotMatch(compareBody, /renderCourseSixMonthCards/);
assert.match(styles, /course-six-month-grid/);
assert.match(styles, /course-aptitude-label\.slightly-good/);
assert.match(styles, /course-aptitude-label\.slightly-bad/);
assert.match(styles, /course-rate-excellent\{color:#dc2626;font-weight:950\}/);
assert.match(styles, /grid-template-columns:repeat\(3/);
assert.match(styles, /@media\(max-width:600px\).*course-six-month-grid\{grid-template-columns:1fr/s);
assert.match(index, /data-pane="compare">選手比較<\/button>[\s\S]*data-pane="course-six-month">6か月コース<\/button>[\s\S]*data-pane="motor-recent">モーター10走<\/button>/);
assert.match(index, /app\.js\?v=20261227-heiwajima-attack-display/);
assert.match(index, /styles\.css\?v=20261227-heiwajima-attack-display/);

console.log("recent six-month course display tests passed");






