import { roleCanAccess, type SchoolRole } from "./school-permissions.ts";
export type SchoolNavigationItem={href:string;label:string;disabled?:boolean};
export type SchoolNavigationSection={label:string;icon:"pilotage"|"academic"|"campus"|"finance"|"admin"|"analytics"|"support";items:SchoolNavigationItem[]};
export function getSchoolNavigation(slug:string,role:SchoolRole):SchoolNavigationItem[]{
 const academic=roleCanAccess(role,"academic_write"),admin=role==="director"||role==="admin";
 const items:SchoolNavigationItem[]=[{href:`/${slug}/dashboard`,label:"Vue générale"}];
 if(academic)items.push({href:`/${slug}/students`,label:"Élèves"},{href:`/${slug}/classes`,label:"Classes & cours"},{href:`/${slug}/attendance`,label:"Présences"},{href:`/${slug}/qr-cards`,label:"Cartes QR"});
 if(role==="teacher")items.push({href:`/${slug}/school-life`,label:"Mon espace pédagogique"});
 if(roleCanAccess(role,"student_finance_read"))items.push({href:`/${slug}/accounting`,label:"Comptabilité"});
 if(admin)items.push({href:`/${slug}/team`,label:"Administration personnelle"});
 if(role!=="teacher")items.push({href:`/${slug}/reports`,label:"Rapports"});
 items.push({href:`/${slug}/support`,label:"Support"});return items;
}
export function getSchoolNavigationSections(slug:string,role:SchoolRole):SchoolNavigationSection[]{
 const groups:SchoolNavigationSection[]=[{label:"Pilotage",icon:"pilotage",items:[]},{label:"Gestion académique",icon:"academic",items:[]},{label:"Présences",icon:"campus",items:[]},{label:"Finances",icon:"finance",items:[]},{label:"Administration",icon:"admin",items:[]},{label:"Rapports",icon:"analytics",items:[]},{label:"Assistance",icon:"support",items:[]}];
 for(const item of getSchoolNavigation(slug,role)){const href=item.href;const section=href.endsWith("/dashboard")?"Pilotage":href.endsWith("/students")||href.endsWith("/classes")?"Gestion académique":href.endsWith("/attendance")||href.endsWith("/qr-cards")||href.endsWith("/school-life")?"Présences":href.endsWith("/accounting")?"Finances":href.endsWith("/team")?"Administration":href.endsWith("/reports")?"Rapports":"Assistance";groups.find(g=>g.label===section)?.items.push(item);}
 if(roleCanAccess(role,"academic_write"))groups.find(g=>g.label==="Gestion académique")?.items.push({href:`/${slug}/admissions`,label:"Admissions",disabled:true},{href:`/${slug}/school-life`,label:"Scolarité",disabled:true});
 return groups.filter(g=>g.items.length>0);
}
export function isSchoolNavigationItemActive(pathname:string,href:string):boolean{return pathname===href||pathname.startsWith(`${href}/`);}
