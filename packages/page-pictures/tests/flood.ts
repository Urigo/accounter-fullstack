// What a process might do that a file has taken over: it answers with far more than a picture.
import { writeFileSync } from 'node:fs';

writeFileSync(3, 'ready\n{"pages":1}\n');
for (let megabytes = 0; megabytes < 200; megabytes++) writeFileSync(3, Buffer.alloc(2 ** 20));
