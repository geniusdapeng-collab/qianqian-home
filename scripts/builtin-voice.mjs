import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// 讲稿顺序及时间轴与原音配套。只读取明确列出的文件，不枚举素材目录。
const groups = [
  {
    name: 'voice',
    cues: '46fd67ac4ebb679776418049dedb0189335356a9d8366e3503ad5395993eb66e',
    list: [
      ['home', 'f50848d3c69784a2eaafca65ac3a53673e9af0b78f13e1d7d5eed1c21bb4eeb8'],
      ['film', 'ea2d665c774e6108cfa61a0019da9a23e2f3cc0ca702ab84dbf6862a54d00a80'],
      ['meal', '6b2f81837e8ca302013b89e5f15cef06f9513762bb32ecdd6fc049f0544c2afe'],
      ['welcome', '54d2b22cae3126711aaf9635d0e546b718f42c63970ebd066d86552414e277ba'],
      ['festival', '2d6d2869f867a9e751f5e367dc529c77c936e458059ac7427dd1b4e7d0841304'],
      ['sleep', '04f8b511914736f07905d07b6f27513d59ede9741a38acdb90698349daba45de'],
      ['morning', 'b0a2e97bf8b5036d287dd96c0e187c633b99da841e3ac70724dd24d8bfd7f772'],
      ['away', '9d68a47c5f02d9f9379115924d18b9898a21aab7fab5b5592e580f44b9421102']
    ]
  },
  {
    name: 'express',
    cues: '03fc10d55412ce8d8c306b38545023feed4d9109034dea73d469acd64778b54b',
    list: [
      ['birthday', '2121d891c8d237a5fb11b11fc658e31b9268600658b712f3f08ce7996a9b15e5'],
      ['guest', 'db25638355e771380a42468c61ca15401921bda456942790fa17003836b09901'],
      ['late', 'e9d34f5b4a47c7c77e1030357dbfc94f2071278296efe443abb701a1b4a10166']
    ]
  }
];
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

function load(path) {
  try {
    return readFileSync(new URL('../' + path, import.meta.url));
  } catch (cause) {
    throw new Error('无法读取内置旁白文件 ' + path, { cause });
  }
}

export function builtinVoices(express = false) {
  const { name, cues, list } = groups[express ? 1 : 0];
  const path = 'player/' + name + '.json';
  const contents = load(path);
  let script;
  try {
    script = JSON.parse(contents.toString('utf8'));
  } catch (cause) {
    throw new Error('无法解析内置旁白文件 ' + path, { cause });
  }
  if (sha256(JSON.stringify(script)) !== cues || script.length !== list.length)
    throw new Error(name + ' 内置旁白讲稿或时间轴与录音不符');
  return list.map(([slug, expected], i) => {
    const audio = load('assets/narration/' + slug + '.mp3');
    if (sha256(audio) !== expected) throw new Error(slug + '.mp3 内置旁白内容校验失败');
    return { ...script[i], src: 'data:audio/mpeg;base64,' + audio.toString('base64') };
  });
}
