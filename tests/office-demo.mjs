import {crc32} from 'node:zlib';
export function zip(files){
 const entries=[],index=[];let offset=0;
 for(const [name,value] of Object.entries(files)){
  const file=Buffer.from(name),payload=Buffer.from(value),h=Buffer.alloc(30),d=Buffer.alloc(46);
  h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt32LE(crc32(payload),14);h.writeUInt32LE(payload.length,18);h.writeUInt32LE(payload.length,22);h.writeUInt16LE(file.length,26);
  d.writeUInt32LE(0x02014b50);d.writeUInt16LE(20,4);h.copy(d,6,4,30);d.writeUInt32LE(offset,42);
  entries.push(h,file,payload);index.push(d,file);offset+=h.length+file.length+payload.length;
 }
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(index.length/2,8);end.writeUInt16LE(index.length/2,10);end.writeUInt32LE(Buffer.concat(index).length,12);end.writeUInt32LE(offset,16);
 return Buffer.concat([...entries,...index,end]);
}
export const word=()=>zip({
 '[Content_Types].xml':'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
 '_rels/.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
 'word/document.xml':'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Document preview test</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>'
});
