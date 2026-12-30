<?php

namespace Tests\Feature;

use App\Models\User;
use App\Support\Permissions;
use Database\Seeders\ConstructionSeeder;
use Database\Seeders\RolePermissionSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Spatie\Permission\Models\Permission;
use Spatie\Permission\Models\Role;
use Tests\TestCase;

/** The Roles page lists config/permissions.php, so that must be exactly what the screens and the server use. */
class PermissionsMatchTest extends TestCase
{
    use RefreshDatabase;

    public function test_the_list_the_screens_and_the_server_use_the_same_permissions(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $this->seed(ConstructionSeeder::class);
        $names = Permissions::names();
        $withoutScreen = Permissions::names('without_screen');
        $this->assertSame([], array_values(array_intersect($names, $withoutScreen)));
        $this->assertEqualsCanonicalizing($names, Permission::pluck('name')->all());
        $this->assertCount(count($names), Role::findByName('admin', 'web')->permissions);

        $read = fn (array $folders, array $types) => collect($folders)->flatMap(fn ($folder) => File::allFiles($folder))
            ->filter(fn ($file) => in_array($file->getExtension(), $types, true) && ! str_contains($file->getPathname(), 'i18n'))->map(fn ($file) => $file->getContents())->join("\n");
        $server = $read([app_path(), base_path('routes')], ['php']);
        $front = $read([resource_path('js/src')], ['ts', 'tsx']);
        $all = fn (iterable $modules) => collect($modules)->unique()->flatMap(fn ($name) => ["view {$name}", "create {$name}", "edit {$name}", "delete {$name}"]);

        // The shared list page checks view, create, edit and delete of every module it has a route for.
        $this->assertSame(1, preg_match('/const constructionResourcePermissions[^{]*\{(.*?)\};/s', $front, $block));
        preg_match_all('/: "([a-z ]+)"/', $block[1], $listed);
        $inFront = fn (string $name) => $all($listed[1])->contains($name) || preg_match('/[\'"`]' . preg_quote($name, '/') . '[\'"`]/', $front) === 1;
        $this->assertSame([], array_values(array_filter($names, fn ($name) => ! $inFront($name))), 'In the list, but no screen uses it.');
        $this->assertSame([], array_values(array_filter($withoutScreen, $inFront)), 'A screen uses it, so it belongs in the modules.');

        preg_match_all('/(?:authorizeCompany|companyId)\(\$request, \'([^\']+)\'\)|can\(\'([^\']+)\'\)|permission:([a-z ]+)\'/', $server, $found, PREG_SET_ORDER);
        $checked = collect($found)->map(fn ($match) => end($match))->merge($all(collect(config('construction.resources'))->pluck('permission')))->unique();
        $this->assertGreaterThan(80, $checked->count());
        $this->assertSame([], $checked->diff([...$names, ...$withoutScreen])->values()->all(), 'The server checks it, but it is not in the list.');
    }

    public function test_permissions_have_the_names_and_the_order_of_the_menu(): void
    {
        $menu = collect(config('permissions.menu'));
        // Every module has a name on the screen, in the order of the list.
        $this->assertSame(array_keys(config('permissions.modules')), $menu->flatMap(fn ($modules) => array_keys($modules))->all());

        $sidebar = File::get(resource_path('js/src/lib/sidebar.ts'));
        preg_match_all('/^        label: "([^"]+)"/m', $sidebar, $headings);
        $this->assertSame($menu->keys()->all(), $headings[1]);
        // The name is one a menu, a tab or a part of the settings has. These are not pages, but something done on one.
        $screens = $sidebar . File::get(resource_path('js/src/components/ModuleTabs.tsx')) . File::get(resource_path('js/src/components/SystemTabs.tsx'))
            . File::get(resource_path('js/src/lib/settingsNavigation.ts')) . File::get(resource_path('js/src/pages/ConstructionResourcePage.tsx'));
        $notPages = ['Project Status', 'Extra Money', 'Cancelled Payments', 'Project Departments', 'Roles'];
        $this->assertSame([], $menu->flatMap(fn ($modules) => array_values($modules))->unique()->diff($notPages)->reject(fn ($name) => str_contains($screens, "\"{$name}\""))->values()->all());

        // Both the list of the Roles page and a refusal use that name.
        $this->seed(RolePermissionSeeder::class);
        $user = User::factory()->create(['status' => 'active']);
        $user->givePermissionTo('view roles');
        Sanctum::actingAs($user);
        $list = collect($this->getJson('/api/v1/roles/permissions/available')->assertOk()->json('data'));
        $this->assertSame(Permissions::names(), $list->pluck('name')->all());
        $this->assertSame(['Finance & Payroll', 'Expense Charges'], array_values(collect($list->firstWhere('name', 'view construction expenses'))->only(['menu', 'module'])->sortKeys()->all()));
        $this->assertStringContainsString('You need the \"View Expense Charges\" permission.', $this->getJson('/api/v1/construction/construction-expenses')->assertForbidden()->getContent());
        $this->assertStringContainsString('You need the \"View Users\" permission.', $this->getJson('/api/v1/users')->assertForbidden()->getContent());
    }

    public function test_a_new_permission_in_the_list_appears_by_itself_and_goes_to_the_admin_role_only(): void
    {
        $this->seed(RolePermissionSeeder::class);
        $keeper = Role::create(['name' => 'Storekeeper', 'guard_name' => 'web']);
        $keeper->givePermissionTo('view materials');
        $admin = Role::findByName('admin', 'web');
        $admin->revokePermissionTo('delete users');
        $user = User::factory()->create(['status' => 'active']);
        $user->assignRole('admin');
        Sanctum::actingAs($user);

        config(['permissions.modules.bridges' => ['view']]);
        // An old permission that is not in the list is not offered.
        DB::table('permissions')->insert(['name' => 'view old things', 'guard_name' => 'web']);
        $offered = array_column($this->getJson('/api/v1/roles/permissions/available')->assertOk()->json('data'), 'name');
        $this->assertEqualsCanonicalizing(Permissions::names(), $offered);
        $this->assertContains('view bridges', $offered);

        $this->assertTrue($admin->fresh()->hasPermissionTo('view bridges'));
        // What an administrator chose stays.
        $this->assertFalse($admin->fresh()->hasPermissionTo('delete users'));
        $this->assertSame(['view materials'], $keeper->fresh()->permissions->pluck('name')->all());
    }
}
