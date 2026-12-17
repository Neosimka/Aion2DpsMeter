// Construit a2dCdData.js et a2dCdIcons.js depuis les données du plugin Cooldowns (GPL-3.0, taengu/a2tools-plugins).
const fs=require("fs"),path=require("path");
const src=process.argv[2], out=process.argv[3];
global.window={};
require(path.join(src,"skills.js"));require(path.join(src,"selfbuffs.js"));require(path.join(src,"icons.js"));
const d=window.COOLDOWN_DATA, icons=window.COOLDOWN_ICONS, used=new Set();
const fr=n=>n&&(n.fr||n.en)||"";
const classes={};
for(const [id,c] of Object.entries(d.classes)){
  classes[id]={code:c.code,skills:c.skills.map(s=>{used.add(s.icon);const o={g:s.g,cd:s.cd,i:s.icon,n:fr(s.n)};if(s.noCdr)o.x=1;if(s.ch)o.ch=s.ch;if(s.vc)o.vc=s.vc;if(s.toggle)o.t=1;if(s.proc)o.p=s.proc;return o;})};
}
const buffs={};
for(const [id,b] of Object.entries(d.buffs)){const n=fr(d.buffNames[b.t]);if(!n)continue;used.add(b.icon);buffs[id]=[b.icon,n];}
const self={};for(const [cls,list] of Object.entries(window.COOLDOWN_SELF_BUFFS)){self[cls]=list;}
const head="// Aion2DpsMeter : sorts, recharges et buffs par classe, pour la fenêtre Recharges (a2dCd.js).\n// Données tirées des tables du jeu par l'outil du plugin Cooldowns d'A2Tools\n// (github.com/taengu/a2tools-plugins, GPL-3.0). Généré par tools/a2d/cd_data.cjs : ne pas modifier.\n";
fs.writeFileSync(path.join(out,"a2dCdData.js"),head+"window.A2D_CD="+JSON.stringify({classes,variants:d.variants,buffs,self})+";\n");
const ic={};for(const k of used) if(icons[k]) ic[k]=icons[k];
fs.writeFileSync(path.join(out,"a2dCdIcons.js"),"// Icônes des sorts et des buffs (data: URL), même source que a2dCdData.js (GPL-3.0).\nwindow.A2D_CD_ICONS="+JSON.stringify(ic)+";\n");
console.log(Object.entries(classes).map(([k,c])=>k+"="+c.code+":"+c.skills.length).join(" "), "buffs", Object.keys(buffs).length, "icons", Object.keys(ic).length);
