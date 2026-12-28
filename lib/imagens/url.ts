// Pode ser importado em componente de cliente (não puxa sharp nem pg).
//
// Foto gravada no banco (/api/imagem/[id]) tem uma versão pequena para as
// listas do cardápio; endereço antigo de outro lugar segue como está.
export function versaoMini(url: string): string {
  return url.startsWith('/api/imagem/') ? `${url}?mini=1` : url
}
