<?php

namespace App\Http\Controllers\Api;

use App\Models\User;
use Illuminate\Http\Request;
use Spatie\Permission\Models\Role;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Arr;

class UserController extends BaseController
{
    private const ONLINE_WINDOW_MINUTES = 5;

    protected $model = User::class;

    protected $searchableFields = ['name', 'email', 'username'];

    protected $sortableFields = ['id', 'name', 'email', 'created_at', 'updated_at'];

    protected $relationships = [
        'roles',
        'staff:id,user_id,staff_no,first_name,last_name,email,staff_type',
        'student:id,user_id,admission_no,first_name,last_name',
        'responsible:id,user_id,name,phone1',
    ];

    protected $validationRules = [
        'store' => [
            'name' => 'required|string|max:255',
            'email' => 'required|string|email|max:255|unique:users',
            'username' => 'required|string|min:3|max:100|regex:/^[a-z0-9._-]+$/|unique:users',
            'password' => 'required|string|min:8|confirmed',
            'user_type' => 'in:user,admin',
            'phone' => 'nullable|string|max:20',
            'address' => 'nullable|string|max:500',
            'profile_image' => 'nullable|string|max:255',
            'status' => 'sometimes|in:active,inactive,suspended',
            "role_id" => "required|exists:roles,id"
        ],
        'update' => [
            'name' => 'sometimes|required|string|max:255',
            'email' => 'sometimes|required|string|email|max:255|unique:users,email',
            'username' => 'sometimes|required|string|min:3|max:100|regex:/^[a-z0-9._-]+$/|unique:users,username',
            'password' => 'sometimes|required|string|min:8|confirmed',
            'user_type' => 'sometimes|in:user,admin',
            'phone' => 'nullable|string|max:20',
            'address' => 'nullable|string|max:500',
            'profile_image' => 'nullable|string|max:255',
            'status' => 'sometimes|in:active,inactive,suspended',
            'role_id' => 'sometimes|required|exists:roles,id'
        ]
    ];

    /** Users are grouped by the real person record, not just a label in the UI. */
    public function index(Request $request)
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');
        $category = $request->string('category', 'all')->lower()->value();
        abort_unless(in_array($category, ['all', 'teachers', 'students', 'parents', 'finance', 'others'], true), 422, 'Invalid user category.');

        $query = User::query()->where('company_id', $companyId);
        $hasRole = static fn ($query, array $roles) => $query->whereIn('name', $roles);

        match ($category) {
            'teachers' => $query->where(function ($users) use ($hasRole) {
                $users->whereHas('roles', fn ($roles) => $hasRole($roles, ['teacher']))
                    ->orWhereHas('staff', fn ($staff) => $staff->where('staff_type', 'teacher'));
            }),
            'students' => $query->whereHas('student'),
            'parents' => $query->whereHas('responsible'),
            'finance' => $query->where(function ($users) use ($hasRole) {
                $users->whereHas('roles', fn ($roles) => $hasRole($roles, ['finance', 'accountant']))
                    ->orWhereHas('staff', fn ($staff) => $staff->where('staff_type', 'accountant'));
            }),
            'others' => $query
                ->whereDoesntHave('student')
                ->whereDoesntHave('responsible')
                ->whereDoesntHave('roles', fn ($roles) => $hasRole($roles, ['teacher', 'finance', 'accountant']))
                ->whereDoesntHave('staff', fn ($staff) => $staff->whereIn('staff_type', ['teacher', 'accountant'])),
            default => null,
        };

        $onlineSince = now()->subMinutes(self::ONLINE_WINDOW_MINUTES);
        $now = now();
        $query = $this->applyApiFilters($query, $request, $this->searchableFields, $this->sortableFields, $this->defaultSortField, $this->defaultSortDirection)
            ->with($this->relationships)
            ->withCount(['tokens as online_token_count' => fn ($tokens) => $tokens
                ->where('last_used_at', '>=', $onlineSince)
                ->where(fn ($activeTokens) => $activeTokens
                    ->whereNull('expires_at')
                    ->orWhere('expires_at', '>', $now))]);

        return $this->paginateResponse($query, $request);
    }

    /**
     * Override store method to handle role assignment
     */
    public function store(Request $request)
    {
        $companyId = (int) $request->user()->company_id;
        abort_if($companyId < 1, 403, 'Your user account is not assigned to a company.');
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

        // Custom validation rules for update with proper unique check
        $rules = $this->validationRules['update'];
        if ($request->has('email')) {
            $rules['email'] = 'sometimes|required|string|email|max:255|unique:users,email,' . $id;
        }
        if ($request->has('username')) {
            $rules['username'] = 'sometimes|required|string|min:3|max:100|regex:/^[a-z0-9._-]+$/|unique:users,username,' . $id;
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

        $user->delete();
        $this->logActivity('User was deleted', $user, ['old' => $user->getOriginal()], 'deleted');

        return $this->noContentResponse('User archived.');
    }

}
