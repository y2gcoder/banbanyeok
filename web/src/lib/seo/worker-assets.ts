// Node 개발·빌드에서 쓰는 기본 구현. Worker 빌드에서는 실제 ASSETS 바인딩으로 바꾼다.
export async function fetchWorkerAsset(_path: string): Promise<Response | null> {
  return null;
}
