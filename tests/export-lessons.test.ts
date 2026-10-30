// Writes each lesson's code into a Particle project folder when EXPORT_DIR is set, so
// scripts/compile-lessons.sh can build them with the real Device OS toolchain.
import { describe, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { LESSONS } from '../src/lessons';

const dir = process.env.EXPORT_DIR;

describe.skipIf(!dir)('export lesson sketches', () => {
  it('writes one project per lesson', () => {
    for (const l of LESSONS) {
      const src = path.join(dir!, l.id, 'src');
      fs.mkdirSync(src, { recursive: true });
      fs.writeFileSync(path.join(src, l.file), l.code);
      fs.writeFileSync(path.join(dir!, l.id, 'project.properties'), `name=${l.id}\n`);
    }
  });
});
