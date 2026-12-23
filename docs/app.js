"use strict";

const byId = id => document.getElementById(id);
let viewer, current, toastTimer, mediaURL, requestNumber = 0;
function notify(message) {
  const node = byId("toast");
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.hidden = true, 3000);
}
function report(error) {
  byId("problem").firstElementChild.textContent = error.message || String(error);
  byId("problem").hidden = false;
}
byId("problem").lastElementChild.onclick = () => byId("problem").hidden = true;

function download(file, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
async function saveSettings(config) {
  const text = JSON.stringify(config,null,2);
  const name = "MK_" + config.frame + "_ranges.json";
  try {
    if (bridge) {
      if (!await bridge.postMessage({action:"save", text, name})) return;
    } else download(new Blob([text],{type:"application/json"}),name);
    notify("표시 설정을 JSON으로 저장했습니다.");
  } catch (error) { report(error); }
}

function resetMedia() {
  byId("player").pause();
  for (const id of ["player","inventory"]) {
    byId(id).removeAttribute("src");
    byId(id).hidden = true;
  }
  byId("player").load();
  if (mediaURL) URL.revokeObjectURL(mediaURL);
  mediaURL = null;
}
async function openMedia(path) {
  try {
    if (bridge) return await current.openMedia(path);
    const file = current.openMedia(path);
    if (path.endsWith(".csv")) return download(file,file.name);
    resetMedia();
    const element = byId(path.endsWith(".png") ? "inventory" : "player");
    element.src = mediaURL = URL.createObjectURL(file);
    element.hidden = false;
    if (element.tagName === "VIDEO") await element.play();
  } catch { notify("파일을 열 수 없습니다."); }
}
byId("mediaDialog").onclose = resetMedia;
byId("media").onclick = () => {
  viewer.pause();
  const labels = {
    "all_fields.mp4":"전체 시야", "all_fields_paired.mp4":"DIC 합본 MP4",
    "all_fields_sequential.mp4":"순차 재생", "dic_inventory.png":"DIC 목록", "dic_inventory.csv":"채널 목록 CSV"
  };
  byId("mediaList").replaceChildren(...current.media.map(path => {
    const button = document.createElement("button");
    const file = path.split("/").pop();
    button.textContent = labels[file] || file;
    button.onclick = () => openMedia(path);
    return button;
  }));
  byId("mediaDialog").showModal();
};

async function loadSource(provider) {
  const ticket = ++requestNumber;
  viewer?.pause();
  byId("problem").hidden = true;
  byId("choose").disabled = byId("openImages").disabled = true;
  try {
    const source = await provider();
    if (!source) return;
    const first = source.empty ? null : await source.load(0,-1);
    if (ticket !== requestNumber) return;
    viewer?.dispose();
    const kind = source.empty ? "empty" : source.images ? "images" : source.demo ? "demo" : "folder";
    document.body.dataset.source = kind;
    viewer = mountViewer(source, first);
    current = source;
    const label = source.images ? "이미지" : source.demo ? "합성 예제" : "로컬";
    byId("kind").hidden = byId("clear").hidden = source.empty;
    byId("kind").textContent = label;
    byId("kind").classList.toggle("sample", !!source.demo);
    byId("datasetName").textContent = source.name;
    byId("media").hidden = !source.media.length;

    if (bridge && source.folderID) await bridge.postMessage({action:"accept", id:source.folderID});
  } catch (error) {
    if (ticket === requestNumber) {
      if (!viewer) await loadSource(() => imageSource([]));
      report(error);
    }
  } finally {
    if (ticket === requestNumber) byId("choose").disabled = byId("openImages").disabled = false;
  }
}

async function nativeSource() {
  const descriptor = await bridge.postMessage({action:"choose"});
  if (!descriptor) return null;
  const source = await fromFolder(macFolder(descriptor));
  source.folderID = descriptor.id;
  return source;
}
byId("choose").onclick = () => {
  viewer?.pause();
  if (bridge) loadSource(nativeSource);
  else byId("folder").click();
};
byId("folder").onchange = e => {
  const input = e.target;
  if (input.files.length) loadSource(() => fromFolder(selectedFolder(input.files)));
  input.value = "";
};
byId("help").onclick = () => {
  viewer?.pause();
  byId("helpDialog").showModal();
};
byId("demo").onclick = () => {
  byId("helpDialog").close();
  loadSource(demoSource);
};
function chooseImages() {
  viewer?.pause();
  byId("images").click();
}
function addImages(files) {
  if (files.length) loadSource(() => imageSource(files));
}
function clearWorkspace() {
  byId("toast").hidden = true;
  delete document.body.dataset.frame;
  delete document.body.dataset.loaded;
  loadSource(() => imageSource([]));
}
byId("openImages").onclick = chooseImages;
byId("clear").onclick = clearWorkspace;
byId("images").onchange = event => {
  addImages([...event.target.files]);
  event.target.value = "";
};
window.addEventListener("dragover", event => {
  if (!event.dataTransfer.types.includes("Files")) return;
  event.preventDefault();
  if (document.querySelector("dialog[open]")) return;
  event.dataTransfer.dropEffect = "copy";
  document.body.classList.add("dropping");
});
window.addEventListener("dragleave", event => {
  if (!event.relatedTarget) document.body.classList.remove("dropping");
});
window.addEventListener("drop", event => {
  event.preventDefault();
  document.body.classList.remove("dropping");
  if (!document.querySelector("dialog[open]")) addImages([...event.dataTransfer.files]);
});
clearWorkspace();

if (location.protocol !== "file:" && "serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js", {updateViaCache:"none"}).catch(() => notify("오프라인 준비를 완료하지 못했습니다."));
}
