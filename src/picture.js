// SPDX-License-Identifier: MIT
// Bounded raster imports. Original bytes stay intact. No paths, thumbnails or
// EXIF fields are consulted to choose a destination.
export const limits = Object.freeze({files:512, bytes:512*1024*1024, file:32*1024*1024, pixels:60_000_000})

function check(ok) {
  if (!ok) throw Error('Expected a supported JPEG, PNG, WebP or GIF picture.')
}

export function pictureInfo(bytes) {
  check(bytes instanceof Uint8Array && bytes.byteLength>=14 && bytes.byteLength<=limits.file)
  const d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const n=bytes.length
  const word=(i,little=false)=>d.getUint16(i,little)
  const uint=(i,little=false)=>d.getUint32(i,little)
  const ascii=(i,size)=>String.fromCharCode(...bytes.subarray(i,i+size))
  function frame(ext,width,height) {
    check(width>0 && height>0 && width<=32768 && height<=32768 && width*height<=limits.pixels)
    return {ext,width,height,mime:'image/'+(ext==='jpg'?'jpeg':ext),size:n}
  }
  if (n>=45 && uint(0)===0x89504e47 && uint(4)===0x0d0a1a0a) {
    check(uint(8)===13 && ascii(12,4)==='IHDR' && uint(n-12)===0 && ascii(n-8,4)==='IEND' && uint(n-4)===0xae426082)
    return frame('png',uint(16),uint(20))
  }
  if (['GIF87a','GIF89a'].includes(ascii(0,6))) {
    check(n>19 && bytes[n-1]===0x3b)
    return frame('gif',word(6,true),word(8,true))
  }
  if (n>=26 && ascii(0,4)==='RIFF' && ascii(8,4)==='WEBP') {
    check(uint(4,true)+8===n && uint(16,true)<=n-20)
    const type=ascii(12,4)
    if (type==='VP8L' && bytes[20]===47) return frame('webp',1+(word(21,true)&16383),1+((uint(21,true)>>>14)&16383))
    if (type==='VP8X' && n>=30) return frame('webp',1+(uint(23,true)>>>8),1+(uint(26,true)>>>8))
    if (type==='VP8 ' && n>=30 && bytes[23]===157 && word(24)===0x012a) return frame('webp',word(26,true)&16383,word(28,true)&16383)
  }
  if (word(0)===0xffd8 && word(n-2)===0xffd9) {
    let i=2
    while(i<n-9 && bytes[i]===255) {
      while(i<n && bytes[i]===255)i++
      check(i+3<n)
      const tag=bytes[i++], length=word(i)
      check(length>=2 && i+length<=n)
      if (tag===0xda || tag===0xd9) break
      if ([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(tag)) {
        check(length>=8)
        return frame('jpg',word(i+5),word(i+3))
      }
      i+=length
    }
  }
  throw Error('Unsupported picture or incomplete file.')
}

export async function digest(bytes) {
  const sum=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
  return Array.from(sum,v=>v.toString(16).padStart(2,'0')).join('')
}

// No filenames or directories supplied by a peer are used. Folder access is
// granted only by the local browser's picker. Never search an existing folder.
export async function pictureFolder(dir) {
  if (!dir || dir.kind!=='directory' || dir.name!=='Yawn Inbox') throw Error('Choose a folder named Yawn Inbox.')
  const name='batch-'+crypto.randomUUID()
  async function absent(folder,child,method) {
    try { await folder[method](child) }
    catch (err) { if (err?.name==='NotFoundError') return; throw err }
    throw Error('Use a new batch folder.')
  }
  await absent(dir,name,'getDirectoryHandle')
  const batch=await dir.getDirectoryHandle(name,{create:true})
  return async function store(bytes,sha,index,active) {
    check(active() && Number.isSafeInteger(index) && index>=0 && index<limits.files)
    const info=pictureInfo(bytes)
    check(await digest(bytes)===sha)
    const filename=String(index+1).padStart(4,'0')+'-'+sha.slice(0,16)+'.'+info.ext
    await absent(batch,filename,'getFileHandle')
    check(active())
    const handle=await batch.getFileHandle(filename,{create:true})
    check((await handle.getFile()).size===0 && active())
    const writer=await handle.createWritable({mode:'exclusive'})
    try {
      check(active())
      await writer.write(bytes)
      check(active())
      await writer.close()
    } catch (err) { await writer.abort().catch(()=>{}); throw err }
    const file=await handle.getFile()
    check(file.size===info.size)
    const read=new Uint8Array(await file.arrayBuffer())
    try { check(await digest(read)===sha) } finally { read.fill(0) }
  }
}
