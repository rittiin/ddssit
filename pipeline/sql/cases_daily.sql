-- =====================================================================
-- ยอดผู้ป่วย/เสียชีวิต รายวัน × โรค × กลุ่มอายุ × จังหวัด × อำเภอ
-- นับ 2 แบบ: basis = 'onset' (ตามวันเริ่มป่วย) และ 'treat' (ตามวันที่เข้ารับการรักษา)
-- export_json.py รันไฟล์นี้แบบอ่านอย่างเดียว · รวมยอดในฐานข้อมูล (GROUP BY)
-- จึงไม่มีข้อมูลรายบุคคลออกจากฐานข้อมูลเลย
--
-- ตัวแปรที่ export_json.py ส่งให้:  %(year_start)s = 1 ม.ค. ของปี , %(year_end)s = 1 ม.ค. ปีถัดไป
--
-- คอลัมน์ของ d506.d506 ตามเอกสาร "DDS situation dashboard/docs/แหล่งข้อมูล.md"
--    onset_date                วันเริ่มป่วย
--    treated_date              วันที่เข้ารับการรักษา
--    epidem_report_group_code  รหัสโรค 506
--    epidem_chw_code / epidem_amp_code / epidem_tmb_code   จังหวัด / อำเภอ / ตำบล ขณะป่วย (อำเภอ/ตำบล 2 หลัก)
--    age_y, death_date, status ('8' = รายงานที่ใช้นับ)
-- ชื่อโรค/กลุ่มโรค ไทย-อังกฤษ จาก d506_food และ d506_food_eng (เชื่อมด้วยรหัส 506)
-- !! ทดสอบใน DBeaver ก่อนใช้จริง (แทน %(year_start)s / %(year_end)s ด้วยวันที่)
-- =====================================================================
WITH dz_th AS (
  SELECT DISTINCT ON (ltrim(trim(epidem_report_group_code::text), '0'))
         ltrim(trim(epidem_report_group_code::text), '0') AS dz_code,
         disease_th, disease AS disease_en, disease_gr AS gr_th
  FROM d506_food
  ORDER BY ltrim(trim(epidem_report_group_code::text), '0')
),
dz_en AS (
  SELECT DISTINCT ON (ltrim(trim(epidem_report_group_code::text), '0'))
         ltrim(trim(epidem_report_group_code::text), '0') AS dz_code,
         disease AS disease_en, disease_gr AS gr_en
  FROM d506_food_eng
  ORDER BY ltrim(trim(epidem_report_group_code::text), '0')
),
dz AS (
  SELECT t.dz_code, t.disease_th, COALESCE(e.disease_en, t.disease_en) AS disease_en,
         t.gr_th, e.gr_en
  FROM dz_th t LEFT JOIN dz_en e USING (dz_code)
),
base AS (
  SELECT
    l.onset_date::date   AS onset_d,
    l.treated_date::date AS treat_d,
    ltrim(trim(l.epidem_report_group_code::text), '0') AS dz_code,
    CASE
      WHEN l.age_y IS NULL       THEN 'unk'
      WHEN l.age_y::numeric < 5  THEN '0-4'
      WHEN l.age_y::numeric < 10 THEN '5-9'
      WHEN l.age_y::numeric < 15 THEN '10-14'
      WHEN l.age_y::numeric < 20 THEN '15-19'
      WHEN l.age_y::numeric < 30 THEN '20-29'
      WHEN l.age_y::numeric < 40 THEN '30-39'
      WHEN l.age_y::numeric < 50 THEN '40-49'
      WHEN l.age_y::numeric < 60 THEN '50-59'
      ELSE '60+'
    END AS age_group,
    lpad(regexp_replace(l.epidem_chw_code::text, '\D', '', 'g'), 2, '0') AS prov_code,
    lpad(regexp_replace(l.epidem_chw_code::text, '\D', '', 'g'), 2, '0')
      || lpad(right(regexp_replace(l.epidem_amp_code::text, '\D', '', 'g'), 2), 2, '0') AS amp_code,
    lpad(regexp_replace(l.epidem_chw_code::text, '\D', '', 'g'), 2, '0')
      || lpad(right(regexp_replace(l.epidem_amp_code::text, '\D', '', 'g'), 2), 2, '0')
      || lpad(right(regexp_replace(l.epidem_tmb_code::text, '\D', '', 'g'), 2), 2, '0') AS tmb_code,
    (l.death_date IS NOT NULL) AS died
  FROM d506.d506 l
  WHERE l.status = '8'
    AND (
          (l.onset_date   >= %(year_start)s AND l.onset_date   < %(year_end)s)
       OR (l.treated_date >= %(year_start)s AND l.treated_date < %(year_end)s)
    )
),
src AS (
  SELECT 'onset' AS basis, onset_d AS rep_date, dz_code, age_group, prov_code, amp_code, tmb_code, died
  FROM base
  WHERE onset_d >= %(year_start)s AND onset_d < %(year_end)s AND onset_d <= CURRENT_DATE
  UNION ALL
  SELECT 'treat' AS basis, treat_d AS rep_date, dz_code, age_group, prov_code, amp_code, tmb_code, died
  FROM base
  WHERE treat_d >= %(year_start)s AND treat_d < %(year_end)s AND treat_d <= CURRENT_DATE
)
SELECT
  s.basis,
  s.rep_date,
  dz.dz_code,
  dz.disease_th  AS dz_th,
  dz.disease_en  AS dz_en,
  dz.gr_th,
  dz.gr_en,
  s.age_group,
  s.prov_code,
  s.amp_code,
  s.tmb_code,
  COUNT(*)::int                               AS cases,
  COUNT(*) FILTER (WHERE s.died)::int         AS deaths
FROM src s
JOIN dz ON dz.dz_code = s.dz_code
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11;
