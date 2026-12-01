// ZIP's stored method keeps the original JPEG bytes. UTF-8 entry names allow
// topic titles to be used directly as Markdown filenames inside the archive.
function buildStoredZip(files) {
  const encoder = new TextEncoder();
  const localParts = [];
  const directory = [];
  let offset = 0;
  let directorySize = 0;
  if (files.length > 65535) throw new Error("Too many files for one ZIP. Export a single topic.");

  const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
    for (let bit = 0; bit < 8; bit++) {
      value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
    }
    return value;
  });

  for (const { name, bytes } of files) {
    const filename = encoder.encode(name);
    let checksum = 0xffffffff;
    for (const byte of bytes) checksum = crcTable[(checksum ^ byte) & 255] ^ (checksum >>> 8);
    checksum = (checksum ^ 0xffffffff) >>> 0;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true); // version needed
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint16(12, 0x21, true); // DOS date 1980-01-01
    local.setUint32(14, checksum, true);
    local.setUint32(18, bytes.length, true);
    local.setUint32(22, bytes.length, true);
    local.setUint16(26, filename.length, true);
    localParts.push(local.buffer, filename, bytes);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true); // version made by
    // Fields from "version needed" through "extra field length" are common.
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4, 26), 6);
    central.setUint32(42, offset, true);
    directory.push(central.buffer, filename);
    offset += local.byteLength + filename.length + bytes.length;
    directorySize += central.byteLength + filename.length;
    if (offset + directorySize > 0xffffffff) {
      throw new Error("This ZIP exceeds 4 GB. Export a single topic.");
    }
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, directorySize, true);
  end.setUint32(16, offset, true);
  return new Blob([...localParts, ...directory, end.buffer], { type: "application/zip" });
}
