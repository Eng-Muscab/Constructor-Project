import AppLoader from "../../components/AppLoader";
import { Fragment, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import Icon from "../../components/Icon";
import { roleApi } from "../../services/role";
import { IRole } from "../../types";
import { ACTIONS, Module, namesOf, pretty, sentence, setKey } from "./roleUtils";

type Props = {
    role: IRole;
    modules: Module[];
    matrixNames: string[];
    loading: boolean;
    onClose: () => void;
};

/** Full-page module × action permission grid for one role. */
export default function PermissionMatrix({ role, modules, matrixNames, loading, onClose }: Props) {
    const client = useQueryClient();
    const [checked, setChecked] = useState<Set<string>>(() => new Set(
        (role.permissions || []).map(permission => permission.name).filter(item => matrixNames.includes(item))));
    const [checkedBase] = useState(() => setKey(checked));
    const [matrixSearch, setMatrixSearch] = useState("");

    const setMany = (names: string[], on: boolean) => {
        setChecked(current => { const next = new Set(current); names.forEach(item => on ? next.add(item) : next.delete(item)); return next; });
    };
    const visibleModules = modules.filter(module => `${module.menu} ${module.name}`.toLowerCase().includes(matrixSearch.trim().toLowerCase()));
    const visibleNames = visibleModules.flatMap(namesOf);
    const allVisibleChecked = visibleNames.length > 0 && visibleNames.every(item => checked.has(item));
    // Only the columns that some permission uses.
    const actions = ACTIONS.filter(action => modules.some(module => module.cells[action]));
    const hasOthers = modules.some(module => module.others.length > 0);
    const saveMatrix = async () => {
        // keep a permission that is not in the list exactly as it was
        const untouched = (role.permissions || []).map(permission => permission.name).filter(item => !matrixNames.includes(item));
        try {
            await roleApi.assignPermissions(role.id, [...untouched, ...checked]);
            toast.success(`Permissions saved for ${pretty(role.name)}`);
            client.invalidateQueries({ queryKey: ["roles"] });
            client.invalidateQueries({ queryKey: ["auth"] });
            onClose();
        } catch (error: any) { toast.error(error?.message || "Could not save permissions"); }
    };

    return <div className="set-page role-matrix-page">
        <div className="set-head">
            <div><h2>Permission</h2><p>Manage permissions for <b>{pretty(role.name)}</b></p></div>
            <div className="set-head-tools">
                <button className="btn btn-outline-dark" onClick={onClose}><Icon name="arrowLeft" size={15}/> Back to Roles</button>
                <button className="btn btn-primary" onClick={saveMatrix} disabled={setKey(checked) === checkedBase}>Save Permissions</button>
            </div>
        </div>
        <section className="panel set-matrix">
            <div className="set-matrix-toolbar">
                <div className="set-matrix-left">
                    <div className="table-search">
                        <Icon name="search" size={16}/>
                        <input value={matrixSearch} onChange={e => setMatrixSearch(e.target.value)} placeholder="Search permissions" aria-label="Search permissions"/>
                    </div>
                    <label className="set-check"><input type="checkbox" checked={allVisibleChecked} onChange={() => setMany(visibleNames, !allVisibleChecked)}/> Check all</label>
                </div>
                <span>Role: <b>{pretty(role.name)}</b></span>
            </div>
            <div className="table-wrap"><table>
                <thead><tr><th>Menu</th><th>Allow All</th>{actions.map(action => <th key={action}>{sentence(action)}</th>)}{hasOthers && <th>Other</th>}</tr></thead>
                <tbody>
                    {visibleModules.map((module, index) => {
                        const names = namesOf(module);
                        const all = names.every(item => checked.has(item));
                        return <Fragment key={module.name}>
                            {module.menu !== visibleModules[index - 1]?.menu && <tr className="set-matrix-menu"><th scope="colgroup" colSpan={actions.length + 2 + (hasOthers ? 1 : 0)}>{module.menu}</th></tr>}
                            <tr>
                            <td>{module.name}</td>
                            <td><input type="checkbox" aria-label={`Allow all ${module.name}`} checked={all} onChange={() => setMany(names, !all)}/></td>
                            {actions.map(action => {
                                const permission = module.cells[action];
                                return <td key={action}>
                                    {permission
                                        ? <input type="checkbox" aria-label={`${sentence(action)} ${module.name}`} checked={checked.has(permission)} onChange={() => setMany([permission], !checked.has(permission))}/>
                                        : <span className="set-dash">—</span>}
                                </td>;
                            })}
                            {hasOthers && <td>{module.others.length
                                ? module.others.map(permission => <label className="set-check" key={permission}><input type="checkbox" checked={checked.has(permission)} onChange={() => setMany([permission], !checked.has(permission))}/> {sentence(permission.split(" ")[0])}</label>)
                                : <span className="set-dash">—</span>}</td>}
                            </tr>
                        </Fragment>;
                    })}
                    {!visibleModules.length && <tr>
                        <td colSpan={actions.length + 2 + (hasOthers ? 1 : 0)} className="dt-empty">{loading ? <AppLoader size="table"/> : <b>No modules match your search.</b>}</td>
                    </tr>}
                </tbody>
            </table></div>
        </section>
    </div>;
}
