import {inspect} from './check.mjs';
const [selection,mesh,response,length] = document.querySelectorAll('input');
const out = document.querySelector('pre');
let serial = 0;
function reset(){ serial++; out.textContent = ''; }
document.addEventListener('input',reset);
document.querySelector('button').onclick = async () => {
  reset();
  const ticket = serial;
  const files = [selection,mesh,response].map(x => x.files[0]);
  const distance = length.valueAsNumber;
  try {
    if (files.some((f,i)=> !f || f.size > (i===1?64:1)*1024**2))
      throw Error('Выберите три файла в пределах лимита 1 / 64 / 1 МиБ');
    const [a,b,c] = await Promise.all([files[0].text(), files[1].arrayBuffer(), files[2].text()]);
    const report = await inspect(b,JSON.parse(a),JSON.parse(c),distance);
    if(ticket===serial) out.textContent = JSON.stringify(report,null,2);
  } catch(e) {
    if(ticket===serial) out.textContent = e instanceof SyntaxError ? 'Ошибка JSON' : e.message;
  }
};
