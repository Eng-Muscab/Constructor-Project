<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Api\Concerns\ResolvesWho;
use App\Models\User;
use App\Support\TableSearch;
use App\Support\DeletedRecords;
use Illuminate\Http\Request;
use Spatie\Permission\Models\Role;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Arr;

class UserController extends BaseController
{
    use ResolvesWho;

    private const ONLINE_WINDOW_MINUTES = 5;

    protected $model = User::class;

    protected $searchableFields = ['name', 'email', 'username'];

    protected $sortableFields = ['id', 'name', 'email', 'created_at', 'updated_at'];

    protected $relationships = ['roles'];

    protected $validationRules = [
        'store' => [
            'name' => 'required|string|max:255',
            'email' => 'required_without:username|nullable|string|email|max:255|unique:users',
            'username' => 'required_without:email|nullable|string|min:3|max:100|regex:/^[a-z0-9._-]+$/|unique:users',
            'password' => 'required|string|min:8|confirmed',
            'user_type' => 'in:user,admin',
            'phone' => 'nullable|string|max:20|phone',
            'address' => 'nullable|string|max:500',
            'profile_image' => 'nullable|string|max:255',
            'status' => 'sometimes|in:active,inactive,suspended',
            "role_id" => "required|exists:roles,id"
        ],
        'update' => [
            'name' => 'sometimes|required|string|max:255',
            'email' => 'sometimes|required_without:username|nullable|string|email|max:255|unique:users,email',
            'username' => 'sometimes|required_without:email|nullable|string|min:3|max:100|regex:/^[a-z0-9._-]+$/|unique:users,username',
            'password' => 'sometimes|required|string|min:8|confirmed',
            'user_type' => 'sometimes|in:user,admin',
            'phone' => 'nullable|string|max:20|phone',
            'address' => 'nullable|string|max:500',
            'profile_image' => 'nullable|string|max:255',
            'status' => 'sometimes|in:active,inactive,suspended',
            'role_id' => 'sometimes|required|exists:roles,id'
        ]
    ];

    public function index(Request $request)
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');
        $filters = $request->validate(['search' => ['nullable', 'string', 'max:100'], 'role_id' => ['nullable', 'integer'], 'date_from' => ['nullable', 'date'], 'date_to' => ['nullable', 'date']]);
        $query = User::query()->where('company_id', $companyId)
            ->when($filters['role_id'] ?? null, fn ($users, $role) => $users->whereHas('roles', fn ($roles) => $roles->whereKey($role)))
            ->when($filters['date_from'] ?? null, fn ($users, $date) => $users->whereDate('created_at', '>=', $date))
            ->when($filters['date_to'] ?? null, fn ($users, $date) => $users->whereDate('created_at', '<=', $date))
            ->tap(fn ($users) => TableSearch::apply($users, $filters['search'] ?? null, [
                'text' => ['users.name', 'users.email', 'users.username', 'users.phone', TableSearch::who('users', $companyId),
                    "(SELECT GROUP_CONCAT(roles.name SEPARATOR ' ') FROM model_has_roles held JOIN roles ON roles.id = held.role_id WHERE held.model_id = users.id AND held.model_type = " . DB::getPdo()->quote(User::class) . ')'],
                'words' => ['users.status'],
            ]));

        $onlineSince = now()->subMinutes(self::ONLINE_WINDOW_MINUTES);
        $now = now();
        $query = $this->applyApiFilters($query, $request, $this->searchableFields, $this->sortableFields, $this->defaultSortField, $this->defaultSortDirection)
            ->with($this->relationships)
            ->withCount(['tokens as online_token_count' => fn ($tokens) => $tokens
                ->where('last_used_at', '>=', $onlineSince)
                ->where(fn ($activeTokens) => $activeTokens
                    ->whereNull('expires_at')
                    ->orWhere('expires_at', '>', $now))]);

        $response = $this->paginateResponse($query, $request);
        $page = $response->getOriginalContent();
        $this->attachWho($companyId, 'users', $page->getCollection());
        // Who created the role is only shown on the Roles page, and is looked up for each role.
        $page->getCollection()->each(fn ($user) => $user->roles->each->setAppends([]));

        return $response->setData($page);
    }

    public function uploadPhoto(Request $request)
    {
        abort_unless(
            $request->user()->can('create users') || $request->user()->can('edit users'),
            403,
            'You do not have permission to upload user photos.'
        );
        $validated = $request->validate([
            'photo' => 'required|image|mimes:jpeg,png,webp|max:2048',
        ]);
        // The same public folder as a user's own profile picture, so it opens on any address and port.
        $name = $validated['photo']->hashName();
        $validated['photo']->move(public_path('upload/profile_images'), $name);

        return $this->successResponse(['url' => "/upload/profile_images/{$name}"]);
    }

    /**
     * Override store method to handle role assignment
     */
    public function store(Request $request)
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');
        $this->fillMissingEmail($request);
        // Custom validation with unique email check
        $validated = $request->validate($this->validationRules['store']);
        abort_if(
            ($validated['user_type'] ?? 'user') === 'admin' && ! $request->user()->can('edit roles'),
            403,
            'You cannot create administrator accounts.'
        );

        // Hash password if provided
        if (isset($validated['password'])) {
            $validated['password'] = Hash::make($validated['password']);
        }

        // Create the user, not including role_id
        $userData = Arr::except($validated, ['role_id']);
        $user = $this->model::create($userData);
        $user->forceFill(['company_id' => $companyId])->save();

        // Assign role using Spatie's permission system
        if (isset($validated['role_id'])) {
            $role = Role::findOrFail($validated['role_id']);
            abort_if($role->name === 'admin' && ! $request->user()->can('edit roles'), 403, 'You cannot assign the administrator role.');
            $user->assignRole($role->name);
        }
        // Load relationships for response
        if (!empty($this->relationships)) {
            $user->load($this->relationships);
        }

        $this->auditUser($request, 'created', $user, $userData);

        return $this->createdResponse($user);
    }

    /**
     * Override update method to handle role assignment and unique email validation
     */
    public function update(Request $request, $id)
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');
        $user = $this->model::where('company_id', $companyId)->find($id);
        if (!$user) {
            return $this->notFoundResponse();
        }

        if ($request->has('email')) {
            $this->fillMissingEmail($request);
        }
        // Custom validation rules for update with proper unique check
        $rules = $this->validationRules['update'];
        if ($request->has('email')) {
            $rules['email'] = 'sometimes|required_without:username|nullable|string|email|max:255|unique:users,email,' . $id;
        }
        if ($request->has('username')) {
            $rules['username'] = 'sometimes|required_without:email|nullable|string|min:3|max:100|regex:/^[a-z0-9._-]+$/|unique:users,username,' . $id;
        }

        $validated = $request->validate($rules);
        $currentUserType = $user->user_type?->value ?? $user->user_type;
        abort_if(
            ($validated['user_type'] ?? null) === 'admin'
                && $currentUserType !== 'admin'
                && ! $request->user()->can('edit roles'),
            403,
            'You cannot promote accounts to administrator.'
        );

        abort_if(
            array_key_exists('status', $validated)
                && $validated['status'] !== 'active'
                && (int) $request->user()->id === (int) $user->id,
            422,
            'You cannot deactivate your own account.'
        );

        // Hash password if provided
        if (isset($validated['password'])) {
            $validated['password'] = Hash::make($validated['password']);
        }

        // Update the user, not including role_id
        $userData = Arr::except($validated, ['role_id']);
        $user->update($userData);

        // Closing an account also revokes already-issued Sanctum tokens immediately.
        if (array_key_exists('status', $validated) && $validated['status'] !== 'active') {
            $user->tokens()->delete();
        }

        // Handle role assignment if role_id is provided
        if (isset($validated['role_id'])) {
            $role = Role::findOrFail($validated['role_id']);
            abort_if($role->name === 'admin' && ! $request->user()->can('edit roles'), 403, 'You cannot assign the administrator role.');
            $user->syncRoles([$role->name]);
        }
        // Load relationships for response
        if (!empty($this->relationships)) {
            $user->load($this->relationships);
        }

        $this->auditUser($request, 'updated', $user, $userData);

        return $this->successResponse($user, 'User updated successfully');
    }

    public function show($id)
    {
        $request = request();
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');
        $user = User::where('company_id', $companyId)->with($this->relationships)->find($id);
        abort_if(! $user, 404, 'User not found.');

        return $this->successResponse($user);
    }

    public function destroy($id)
    {
        $request = request();
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');
        $user = User::where('company_id', $companyId)->find($id);
        abort_if(! $user, 404, 'User not found.');
        abort_if((int) $request->user()->id === (int) $user->id, 422, 'You cannot delete your own account.');

        DB::transaction(function () use ($request, $user) {
            $row = DB::table('users')->where('id', $user->id)->lockForUpdate()->first();
            DeletedRecords::remove($request, 'users', $row, $user);
            $this->logActivity('User was deleted', $user, ['reason' => $request->input('reason')], 'deleted');
            $this->auditUser($request, 'deleted', $user, ['reason' => $request->input('reason')]);
        });

        return $this->noContentResponse('User deleted.');
    }

    /** Every account needs an email in the database, so one with only a username gets an address that receives nothing. */
    private function fillMissingEmail(Request $request): void
    {
        $username = $request->input('username');
        if (! $request->filled('email') && is_string($username) && preg_match('/^[a-z0-9._-]{3,100}$/', $username)) {
            $request->merge(['email' => $username . '@users.invalid']);
        }
    }

    /** Feeds the "Who" column and Activity Logs. Passwords are never logged. */
    private function auditUser(Request $request, string $event, User $user, array $values): void
    {
        $values = Arr::except($values, ['password']);
        DB::table('audit_logs')->insert([
            'company_id' => $user->company_id,
            'user_id' => $request->user()->id,
            'event' => $event,
            'auditable_type' => 'users',
            'auditable_id' => $user->id,
            'new_values' => $values ? json_encode($values, JSON_THROW_ON_ERROR) : null,
            'ip_address' => $request->ip(),
            'request_id' => $request->header('X-Request-Id'),
            'created_at' => now(),
        ]);
    }

}
