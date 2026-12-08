import { db, pool } from '../db/index.js';
import { departments } from '../db/schema/departments.js';
import { zones } from '../db/schema/zones.js';
import { ppeItems } from '../db/schema/ppe-items.js';
import { zonePpeRequirements } from '../db/schema/zone-ppe-requirements.js';
import { cameras } from '../db/schema/cameras.js';
import { employees } from '../db/schema/employees.js';

const DEFAULT_PPE_ITEMS = [
  'Hardhat',
  'High-Vis Vest',
  'Mask',
  'Safety Goggles',
  'Protective Gloves',
  'Safety Boots',
];

const DEFAULT_DEPARTMENTS = [
  'Assembly Line A',
  'Fabrication Yard',
  'Warehouse 4',
  'Chemical Processing',
  'Maintenance B',
  'Heavy Machining',
];

async function seed() {
  const includeDemoData = process.argv.includes('--demo');
  console.log(
    `Seeding baseline PPE items, departments, and default plant zones${includeDemoData ? ' (+ optional demo records)' : ''}...`
  );

  // 1. Seed PPE master items
  const existingPpe = await db.select().from(ppeItems);
  const ppeMap = new Map(existingPpe.map((p) => [p.name.toLowerCase(), p]));

  for (const name of DEFAULT_PPE_ITEMS) {
    if (!ppeMap.has(name.toLowerCase())) {
      const [inserted] = await db.insert(ppeItems).values({ name }).returning();
      ppeMap.set(name.toLowerCase(), inserted);
    }
  }

  // 2. Seed Departments
  const existingDepts = await db.select().from(departments);
  const deptMap = new Map(existingDepts.map((d) => [d.name.toLowerCase(), d]));

  for (const name of DEFAULT_DEPARTMENTS) {
    if (!deptMap.has(name.toLowerCase())) {
      const [inserted] = await db.insert(departments).values({ name }).returning();
      deptMap.set(name.toLowerCase(), inserted);
    }
  }

  // 3. Seed default zones if none exist
  let allZones = await db.select().from(zones);
  if (allZones.length === 0) {
    const sampleZones = [
      { name: 'Bay 1 Assembly Floor', dept: 'Assembly Line A', risk_level: 'Moderate' },
      { name: 'Welding & Cutting Zone', dept: 'Fabrication Yard', risk_level: 'High' },
      { name: 'Loading Dock North', dept: 'Warehouse 4', risk_level: 'High' },
    ];

    const hardhat = ppeMap.get('hardhat');
    const vest = ppeMap.get('high-vis vest');

    for (const z of sampleZones) {
      const dept = deptMap.get(z.dept.toLowerCase());
      if (!dept) continue;
      const [createdZone] = await db
        .insert(zones)
        .values({
          name: z.name,
          department_id: dept.id,
          risk_level: z.risk_level,
        })
        .returning();

      for (const item of [hardhat, vest]) {
        if (item) {
          await db
            .insert(zonePpeRequirements)
            .values({
              zone_id: createdZone.id,
              ppe_item_id: item.id,
              mandatory: true,
            })
            .onConflictDoNothing();
        }
      }
    }
    allZones = await db.select().from(zones);
  }

  // 4. Optional demo cameras & fictional employee records (--demo)
  if (includeDemoData && allZones.length > 0) {
    const existingCameras = await db.select().from(cameras);
    if (existingCameras.length === 0) {
      await db.insert(cameras).values([
        {
          name: 'Local Webcam Demo (Device 0)',
          camera_type: 'USB Webcam',
          zone_id: allZones[0].id,
          rtsp_url: '0',
          location_notes: 'Local workstation camera index 0 for testing',
          status: 'Online',
        },
      ]);
    }

    const existingEmployees = await db.select().from(employees);
    if (existingEmployees.length === 0) {
      await db
        .insert(employees)
        .values([
          {
            employee_code: 'EMP-DEMO-001',
            name: 'Alex Rivera (Demo)',
            designation: 'Line Operator',
            department_id: allZones[0].department_id,
            department_name: 'Assembly Line A',
            zone_id: allZones[0].id,
            email: 'alex.rivera@example.com',
            rfid_badge_id: 'RFID-DEMO-001',
            status: 'Active',
          },
          {
            employee_code: 'EMP-DEMO-002',
            name: 'Jordan Patel (Demo)',
            designation: 'Safety Supervisor',
            department_id: allZones[0].department_id,
            department_name: 'Assembly Line A',
            zone_id: allZones[0].id,
            email: 'jordan.patel@example.com',
            rfid_badge_id: 'RFID-DEMO-002',
            status: 'Active',
          },
        ])
        .onConflictDoNothing();
    }
  }

  console.log('Seed completed successfully.');
  await pool.end();
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
