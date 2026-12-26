/**
 * รายชื่อจุดฝังเข็มในสัตว์ (รหัส:ชื่อพินอิน) — ยกมาจากฐานข้อมูลเว็บ JFK ของร้านเอง
 * เป็นแค่ตัวช่วยพิมพ์ในหน้ารักษา หมอพิมพ์จุดที่ไม่อยู่ในนี้เองได้
 */
const RAW = `BL-1:Jīngmíng|BL-2:Zǎnzhú|BL-3:Méichōng|BL-4:Qūchā|BL-5:Wǔchù|BL-6:Chéngguāng|BL-7:Tōngtiān|BL-8:Luòquè|BL-9:Yùzhěn|BL-10:Tiānzhù|BL-11:Dàzhù|BL-12:Fēngmén|BL-13:Fèishù|BL-14:Juéyīnshù|BL-15:Xīnshù|BL-16:Dūshù|BL-17:Géshù|BL-18:Gānshù|BL-19:Dǎnshù|BL-20:Píshù|BL-21:Wèishù|BL-22:Sānjiāoshù|BL-23:Shènshù|BL-24:Qìhǎishù|BL-25:Dàchángshù|BL-26:Guānyuánshù|BL-27:Xiǎochángshù|BL-28:Pángguāngshù|BL-29:Zhōnglǚshù|BL-30:Báihuánshù|BL-31:Shàngliáo|BL-32:Cìliáo|BL-33:Zhōngliáo|BL-34:Xiàliáo|BL-35:Huìyáng|BL-36:Chéngfú|BL-37:Yīnmén|BL-38:Fúxì|BL-39:Wěiyáng|BL-40:Wěizhōng|BL-41:Fùfēn|BL-42:Pòhù|BL-43:Gāohuāngshù|BL-44:Shéntáng|BL-45:Yīxī|BL-46:Géguān|BL-47:Húnmén|BL-48:Yánggāng|BL-49:Yìshè|BL-50:Wèicāng|BL-51:Huāngmén|BL-52:Zhìshì|BL-53:Bāohuāng|BL-54:Zhìbiān|BL-55:Héyáng|BL-56:Chéngjīn|BL-57:Chéngshān|BL-58:Fēiyáng|BL-59:Fūyáng|BL-60:Kūnlún|BL-61:Púcān|BL-62:Shēnmài|BL-63:Jīnmén|BL-64:Jīnggǔ|BL-65:Shùgǔ|BL-66:Zútōnggǔ|BL-67:Zhìyīn|CV-1:Huìyīn|CV-2:Qūgǔ|CV-3:Zhōngjí|CV-4:Guānyuán|CV-5:Shímén|CV-6:Qìhǎi|CV-7:Yīnjiāo|CV-8:Shénquè|CV-9:Shuǐfēn|CV-10:Xiàwǎn|CV-11:Jiànlǐ|CV-12:Zhōngwǎn|CV-13:Shàngwǎn|CV-14:Jùquè|CV-15:Jiūwěi|CV-16:Zhōngtíng|CV-17:Shānzhōng|CV-18:Yùtáng|CV-19:Zǐgōng|CV-20:Huágài|CV-21:Xuánjī|CV-22:Tiāntū|CV-23:Liánquán|CV-24:Chéngjiāng|BI-TONG:Bí Tōng|DA-FENG-MEN:Dà Fēng Mén|DING-CHUAN:Dìng Chuǎn|BA-FENG:Bā Fēng|JIA-JI:Huà Tuó Jiā Jǐ|JIAN-JIAO:Jiàn Jiǎo|JING-JIA-JI:Jǐng Jiā Jǐ|NAO-SHU:Nǎo Shù|SHEN-PENG:Shèn Péng|SHEN-SHU:Shèn Shù|TAI-YANG:Tài Yáng|TIAN-MEN:Tiān Mén|WEI-JIE:Wěi Jié|LIU-FENG:Liù Féng|SHAN-GEN:Shān Gēn|WEI-JIAN:Wěi Jiān|BAI-HUI:Bǎi Huì|ER-JIAN:Ěr Jiān|AN-SHEN:Ān Shén|ZHOU-SHU:Zhǒu Shù|GB-1:Tóngzǐliáo|GB-2:Tīnghuì|GB-3:Shàngguān|GB-4:Hányàn|GB-5:Xuánlú|GB-6:Xuánlí|GB-7:Qūbìn|GB-8:Shuàigǔ|GB-9:Tiānchōng|GB-10:Fúbái|GB-11:Tóuqiàoyīn|GB-12:Wángǔ|GB-13:Běnshén|GB-14:Yángbái|GB-15:Tóulínqì|GB-16:Mùchuāng|GB-17:Zhèngyíng|GB-18:Chénglíng|GB-19:Nǎokōng|GB-20:Fēngchí|GB-21:Jiānjǐng|GB-22:Yuānyè|GB-23:Zhéjīn|GB-24:Rìyuè|GB-25:Jīngmén|GB-26:Dàimài|GB-27:Wǔshū|GB-28:Wéidào|GB-29:Jūliáo|GB-30:Huántiào|GB-31:Fēngshì|GB-32:Zhōngdú|GB-33:Xīyángguān|GB-34:Yánglíngquán|GB-35:Yángjiāo|GB-36:Wàiqiū|GB-37:Guāngmíng|GB-38:Yángfǔ|GB-39:Xuánzhōng|GB-40:Qiūxū|GB-41:Zúlínqì|GB-42:Dìwǔhuì|GB-43:Xiáxī|GB-44:Zúqiàoyīn|GV-1:Chángqiáng|GV-2:Yāoshù|GV-3:Yāoyángguān|GV-4:Mìngmén|GV-5:Xuánshū|GV-6:Jǐzhōng|GV-7:Zhōngshū|GV-8:Jīnsuō|GV-9:Zhìyáng|GV-10:Língtái|GV-11:Shéndào|GV-12:Shēnzhù|GV-13:Táodào|GV-14:Dàzhuī|GV-15:Yǎmén|GV-16:Fēngfǔ|GV-17:Nǎohù|GV-18:Qiángjiān|GV-19:Hòudǐng|GV-20:Bǎihuì|GV-21:Qiándǐng|GV-22:Xìnhuì|GV-23:Shàngxīng|GV-24:Shéntíng|GV-25:Sùliáo|GV-26:Rénzhōng / Shuǐgōu|GV-27:Duìduān|GV-28:Yínjiāo|HT-1:Jíquán|HT-2:Qīnglíng|HT-3:Shàohǎi|HT-4:Língdào|HT-5:Tōnglǐ|HT-6:Yīnxì|HT-7:Shénmén|HT-8:Shàofǔ|HT-9:Shàochōng|KID-1:Yǒngquán|KID-2:Rángǔ|KID-3:Tàixī|KID-4:Dàzhōng|KID-5:Shuǐquán|KID-6:Zhàohǎi|KID-7:Fùliū|KID-8:Jiāoxìn|KID-9:Zhùbīn|KID-10:Yīngǔ|KID-11:Hénggǔ|KID-12:Dàhè|KID-13:Qìxué|KID-14:Sìmǎn|KID-15:Zhōngzhù|KID-16:Huāngshù|KID-17:Shāngqū|KID-18:Shíguān|KID-19:Yīndū|KID-20:Fùtōnggǔ|KID-21:Yōumén|KID-22:Bùláng|KID-23:Shénfēng|KID-24:Língxū|KID-25:Shéncáng|KID-26:Yùzhōng|KID-27:Shùfǔ|LI-1:Shāngyáng|LI-2:Èrjiān|LI-3:Sānjiān|LI-4:Hégǔ|LI-5:Yángxī|LI-6:Piānlì|LI-7:Wēnliū|LI-8:Xiàlián|LI-9:Shànglián|LI-10:Shǒusānlǐ|LI-11:Qūchí|LI-12:Zhǒuliáo|LI-13:Shǒuwǔlǐ|LI-14:Bìnào|LI-15:Jiānyú|LI-16:Jùgǔ|LI-17:Tiāndǐng|LI-18:Fútū|LI-19:Héliáo|LI-20:Yíngxiāng|LIV-1:Dàdūn|LIV-2:Xíngjiān|LIV-3:Tàichōng|LIV-4:Zhōngfēng|LIV-5:Lígōu|LIV-6:Zhōngdū|LIV-7:Xīguān|LIV-8:Qūquán|LIV-9:Yīnbāo|LIV-10:Zúwǔlǐ|LIV-11:Yīnlián|LIV-12:Jímài|LIV-13:Zhāngmén|LIV-14:Qīmén|LU-1:Zhōngfǔ|LU-2:Yúnmén|LU-3:Tiānfǔ|LU-4:Xiábái|LU-5:Chǐzé|LU-6:Kǒngzuì|LU-7:Lièquē|LU-8:Jīngqú|LU-9:Tàiyuān|LU-10:Yújì|LU-11:Shàoshāng|PC-1:Tiānchí|PC-2:Tiānquán|PC-3:Qūzé|PC-4:Xìmén|PC-5:Jiānshǐ|PC-6:Nèiguān|PC-7:Dàlíng|PC-8:Láogōng|PC-9:Zhōngchōng|SI-1:Shàozé|SI-2:Qiángǔ|SI-3:Hòuxī|SI-4:Wàngǔ|SI-5:Yánggǔ|SI-6:Yǎnglǎo|SI-7:Zhīzhèng|SI-8:Xiǎohǎi|SI-9:Jiānzhēn|SI-10:Nàoshù|SI-11:Tiānzōng|SI-12:Bǐngfēng|SI-13:Qūyuán|SI-14:Jiānwàishù|SI-15:Jiānzhōngshù|SI-16:Tiānchuāng|SI-17:Tiānróng|SI-18:Quánliáo|SI-19:Tīnggōng|SP-1:Yǐnbái|SP-2:Dàdū|SP-3:Tàibái|SP-4:Gōngsūn|SP-5:Shāngqiū|SP-6:Sānyīnjiāo|SP-7:Lòugǔ|SP-8:Dìjī|SP-9:Yīnlíngquán|SP-10:Xuèhǎi|SP-11:Jīmén|SP-12:Chōngmén|SP-13:Fǔshè|SP-14:Fùjié|SP-15:Dàhéng|SP-16:Fùāi|SP-17:Shídòu|SP-18:Tiānxī|SP-19:Xiōngxiāng|SP-20:Zhōuróng|SP-21:Dàbāo|ST-1:Chéngqì|ST-2:Sìbái|ST-3:Jùliáo|ST-4:Dìcāng|ST-5:Dàyíng|ST-6:Jiáchē|ST-7:Xiàguān|ST-8:Tóuwéi|ST-9:Rényíng|ST-10:Shuǐtū|ST-11:Qìshè|ST-12:Quēpén|ST-13:Qìhù|ST-14:Kùfáng|ST-15:Wūyì|ST-16:Yīngchuāng|ST-17:Rǔzhōng|ST-18:Rǔgēn|ST-19:Bùróng|ST-20:Chéngmǎn|ST-21:Liángmén|ST-22:Guānmén|ST-23:Tàiyǐ|ST-24:Huáròumén|ST-25:Tiānshū|ST-26:Wàilíng|ST-27:Dàjù|ST-28:Shuǐdào|ST-29:Guīlái|ST-30:Qìchōng|ST-31:Bìguān|ST-32:Fútù|ST-33:Yīnshì|ST-34:Liángqiū|ST-35:Dúbí|ST-36:Zúsānlǐ|ST-37:Shàngjùxū|ST-38:Tiáokǒu|ST-39:Xiàjùxū|ST-40:Fēnglóng|ST-41:Jiěxī|ST-42:Chōngyáng|ST-43:Xiàngǔ|ST-44:Nèitíng|ST-45:Lìduì|TH-1:Guānchōng|TH-2:Yèmén|TH-3:Zhōngzhǔ|TH-4:Yángchí|TH-5:Wàiguān|TH-6:Zhīgōu|TH-7:Huìzōng|TH-8:Sānyángluò|TH-9:Sìdú|TH-10:Tiānjǐng|TH-11:Qīnglěngyuān|TH-12:Xiāoluò|TH-13:Nàohuì|TH-14:Jiānliáo|TH-15:Tiānliáo|TH-16:Tiānyǒu|TH-17:Yìfēng|TH-18:Chìmài|TH-19:Lúxī|TH-20:Jiǎosūn|TH-21:Ěrmén|TH-22:Ěrhéliáo|TH-23:Sīzhúkōng`

export interface AcuPointRef { code: string; name: string }

export const ACU_POINTS: AcuPointRef[] = RAW.split('|').map((row) => {
  const i = row.indexOf(':')
  return { code: row.slice(0, i), name: row.slice(i + 1) }
})

const byKey = new Map(ACU_POINTS.map((p) => [key(p.code), p]))

/** ตัดขีด/ช่องว่าง/วรรณยุกต์พินอินออก — พิมพ์ "bl23" หรือ "shenshu" ก็ต้องเจอ */
function key(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '')
}

export function findPoint(text: string): AcuPointRef | null {
  return byKey.get(key(text)) ?? null
}

export function searchPoints(text: string, limit = 8): AcuPointRef[] {
  const q = key(text)
  if (!q) return []
  const starts = ACU_POINTS.filter((p) => key(p.code).startsWith(q))
  const rest = ACU_POINTS.filter((p) => !starts.includes(p) && key(p.name).includes(q))
  return [...starts, ...rest].slice(0, limit)
}

/** จุดบนเส้นกลางลำตัว ไม่มีซ้าย/ขวา */
export const isMidline = (code: string) => /^(GV|CV)-/.test(code) || code === 'BAI-HUI' || code === 'WEI-JIAN'

export interface AcuMeridian { code: string; label: string; points: AcuPointRef[] }

/** จุดที่ไม่ได้อยู่บนเส้น (รหัสไม่มีเบอร์) รวมไว้กลุ่มเดียว */
export const EXTRA = 'EX'

/** จัดกลุ่มตามเส้นลมปราณ เรียงตามลำดับการไหลของชี่ ให้จิ้มเลือกเส้นก่อนแล้วค่อยเลือกเบอร์ */
export const ACU_MERIDIANS: AcuMeridian[] = [
  ['LU', 'ปอด'], ['LI', 'ลำไส้ใหญ่'], ['ST', 'กระเพาะ'], ['SP', 'ม้าม'], ['HT', 'หัวใจ'], ['SI', 'ลำไส้เล็ก'],
  ['BL', 'กระเพาะปัสสาวะ'], ['KID', 'ไต'], ['PC', 'เยื่อหุ้มหัวใจ'], ['TH', 'ซานเจียว'], ['GB', 'ถุงน้ำดี'], ['LIV', 'ตับ'],
  ['GV', 'กลางหลัง'], ['CV', 'กลางท้อง'], [EXTRA, 'จุดพิเศษ'],
].map(([code, label]) => ({ code, label, points: ACU_POINTS.filter((p) => meridianOf(p.code) === code) }))

/** "BL-23" → "BL", "BAI-HUI" → "EX" */
export function meridianOf(code: string): string {
  return /^([A-Z]+)-\d+$/.exec(code)?.[1] ?? EXTRA
}
