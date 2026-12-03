import { randomUUID } from 'node:crypto'
import fs from 'node:fs'

/** 先写临时文件再改名：读的一方不会读到写了一半的文件 */
export function writeFileAtomicSync(file: string, text: string): void {
  const temp = `${file}.${randomUUID()}.tmp`
  try {
    fs.writeFileSync(temp, text, 'utf-8')
    fs.renameSync(temp, file)
  } catch (err) {
    fs.rmSync(temp, { force: true })
    throw err
  }
}
