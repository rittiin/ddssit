-- =====================================================================
-- ใช้เมื่อต่อฐานข้อมูลได้แล้ว: ดึงจาก datamart d506_daily_bilingual ตรงเข้า export_json.py (ไม่ต้องผ่านไฟล์ Excel)
--
--   python3 pipeline/export_json.py --dsn "host=... dbname=... user=..." --sql pipeline/sql/cases_from_datamart.sql --out web/public/data
--   python3 pipeline/export_json.py --dsn "..." --sql pipeline/sql/cases_from_datamart.sql --min-cell 0 --out web/data-full
--   (รหัสผ่านอ่านจาก PGPASSWORD หรือ ~/.pgpass · ต้องติดตั้ง psycopg2-binary)
--
-- คอลัมน์ตามลำดับของ COLUMNS ใน export_json.py · ผลเหมือน pipeline/from_d506_bilingual.py:
--   รวมยอดในฐานข้อมูล (ไม่มีข้อมูลรายบุคคลออกมา) · ไข้เลือดออก 26_27_66 -> 26 · ชื่อกลุ่มโรคภาษาอังกฤษตามชื่อไทย
--   basis 'report' = ตามวันที่รายงาน, 'onset' = ตามวันเริ่มป่วย (ส่งเฉพาะแถวที่มีค่า)
-- ตัวแปรที่ export_json.py ส่งให้: %(year_start)s = 1 ม.ค. ของปี , %(year_end)s = 1 ม.ค. ปีถัดไป
-- !! ทดสอบใน DBeaver ก่อนใช้จริง (แทน %(year_start)s / %(year_end)s ด้วยวันที่)
-- =====================================================================
WITH dz AS (
  SELECT DISTINCT ON (epidem_report_group_code)
         epidem_report_group_code AS src_code, disease_th, disease AS disease_en, disease_gr_th AS gr_th
  FROM d506_daily_bilingual
  ORDER BY epidem_report_group_code
),
agg AS (
  SELECT date::date AS d, epidem_report_group_code AS src_code, age_group, chw_code, code4amp,
         SUM(count_report) AS cr, SUM(death_report) AS dr, SUM(count_onset) AS co, SUM(death_onset) AS dn
  FROM d506_daily_bilingual
  WHERE date >= %(year_start)s AND date < %(year_end)s
    AND (count_report > 0 OR death_report > 0 OR count_onset > 0 OR death_onset > 0)
  GROUP BY 1, 2, 3, 4, 5
),
named AS (
  SELECT a.*,
         CASE WHEN a.src_code = '26_27_66' THEN '26' ELSE a.src_code END AS dz_code,
         CASE WHEN a.src_code = '26_27_66' THEN 'ไข้เลือดออก' ELSE z.disease_th END AS dz_th,
         CASE WHEN a.src_code = '26_27_66' THEN 'Dengue fever' ELSE z.disease_en END AS dz_en,
         z.gr_th,
         CASE z.gr_th
           WHEN 'กลุ่มโรคติดต่อทางเพศสัมพันธ์' THEN 'Sexually Transmitted Infections'
           WHEN 'กลุ่มโรคติดเชื้อจากการสัมผัส' THEN 'Contact-Transmitted Infections'
           WHEN 'กลุ่มโรคติดเชื้อที่นำโดยแมลง' THEN 'Vector-borne Diseases'
           WHEN 'กลุ่มโรคติดเชื้อที่ป้องกันได้ด้วยวัคซีน' THEN 'Vaccine-Preventable Diseases'
           WHEN 'กลุ่มโรคติดเชื้อระบบทางเดินหายใจ' THEN 'Respiratory Infectious Diseases'
           WHEN 'กลุ่มโรคติดเชื้อระบบประสาทส่วนกลาง' THEN 'Central Nervous System Infections'
           WHEN 'กลุ่มโรคระบบทางเดินอาหารและน้ำ' THEN 'Foodborne and Waterborne Diseases'
           WHEN 'กลุ่มโรคอื่นๆ' THEN 'Other Diseases'
           WHEN 'โรคติดต่อจากสัตว์สู่คน' THEN 'Zoonotic Diseases'
         END AS gr_en
  FROM agg a JOIN dz z USING (src_code)
)
SELECT 'report' AS basis, d AS rep_date, dz_code, dz_th, dz_en, gr_th, gr_en, age_group,
       lpad(chw_code::text, 2, '0') AS prov_code, lpad(code4amp::text, 4, '0') AS amp_code, '' AS tmb_code, cr AS cases, dr AS deaths
FROM named WHERE cr > 0 OR dr > 0
UNION ALL
SELECT 'onset', d, dz_code, dz_th, dz_en, gr_th, gr_en, age_group,
       lpad(chw_code::text, 2, '0'), lpad(code4amp::text, 4, '0'), '', co, dn
FROM named WHERE co > 0 OR dn > 0
ORDER BY 1, 2;
