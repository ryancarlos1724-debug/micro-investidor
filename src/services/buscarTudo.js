// O Supabase devolve no máximo 1.000 linhas por consulta, sem avisar que cortou.
// Esta função busca em partes até trazer tudo, para listas e totais saírem certos.
// montar = função que devolve a consulta NOVA a cada parte. A consulta precisa ter
// uma ordem sem empates (termine com .order('id')), senão uma linha pode repetir.
const POR_VEZ = 1000

export async function buscarTudo(montar) {
  const linhas = []
  for (;;) {
    const { data, error } = await montar().range(linhas.length, linhas.length + POR_VEZ - 1)
    if (error) return { data: null, error }
    linhas.push(...data)
    if (data.length < POR_VEZ) return { data: linhas, error: null }
  }
}
