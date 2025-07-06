import { useState, useEffect } from 'react'
import PropTypes from 'prop-types'
import {
  FormControl,
  FormLabel,
  Input,
  Select,
  Button,
  VStack,
  FormErrorMessage,
  useToast,
  HStack,
  InputGroup,
  InputLeftAddon,
} from '@chakra-ui/react'
import { roleService } from '../../services/roleService'
import { userService } from '../../services/userService'

function UserForm({ user, onSubmit, onCancel }) {
  const [formData, setFormData] = useState({
    username: user?.username || '',
    email: user?.email || '',
    roleId: user?.role?.id || '',
    Department: user?.Department || '',
    phone: user?.phone || '',
    location: user?.location || '',
    isActive: user?.isActive !== undefined ? user.isActive : true,
  })

  const [roles, setRoles] = useState([])
  const [errors, setErrors] = useState({})
  const toast = useToast()

  // Fetch roles when component mounts
  useEffect(() => {
    const loadRoles = async () => {
      try {
        const rolesData = await roleService.getRoles()
        setRoles(rolesData)
      } catch (error) {
        toast({
          title: 'Error loading roles',
          description: 'Could not load available roles',
          status: 'error',
          duration: 3000,
        })
      }
    }
    loadRoles()
  }, [])

  const validateForm = () => {
    const newErrors = {}

    // Username validation
    if (!formData.username.trim()) {
      newErrors.username = 'Username is required'
    } else if (formData.username.length < 2) {
      newErrors.username = 'Username must be at least 2 characters'
    }

    // Email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
    if (!formData.email.trim()) {
      newErrors.email = 'Email is required'
    } else if (!emailRegex.test(formData.email)) {
      newErrors.email = 'Please enter a valid email address'
    }

    // Role validation
    if (!formData.roleId) {
      newErrors.roleId = 'Please select a role'
    }

    // Department validation
    if (!formData.Department.trim()) {
      newErrors.Department = 'Department is required'
    }

    // Phone validation
    if (formData.phone) {
      const phoneDigits = formData.phone.replace(/\D/g, '')
      if (phoneDigits.length !== 10) {
        newErrors.phone = 'Phone number must be exactly 10 digits'
      }
    }

    // Location validation
    if (!formData.location.trim()) {
      newErrors.location = 'Location is required'
    }

    setErrors(newErrors)
    return Object.keys(newErrors).length === 0
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    
    if (validateForm()) {
      try {
        const submitData = {
          username: formData.username,
          email: formData.email,
          roleId: formData.roleId,
          Department: formData.Department,
          isActive: formData.isActive,
          phone: formData.phone, // Included but not in User model; handle in parent or extend model
          location: formData.location, // Included but not in User model; handle in parent or extend model
        }
        await userService.createUser(submitData)
        onSubmit(submitData)
        toast({
          title: 'Success',
          description: 'User created successfully',
          status: 'success',
          duration: 3000,
        })
      } catch (error) {
        toast({
          title: 'Error',
          description: 'Failed to create user',
          status: 'error',
          duration: 3000,
        })
      }
    } else {
      toast({
        title: 'Form Validation Error',
        description: 'Please check the form for errors',
        status: 'error',
        duration: 3000,
      })
    }
  }

  const handleChange = (e) => {
    const { name, value } = e.target
    
    if (name === 'phone') {
      const phoneDigits = value.replace(/\D/g, '')
      const truncatedPhone = phoneDigits.slice(0, 10)
      setFormData(prev => ({ ...prev, [name]: truncatedPhone }))
    } else if (name === 'isActive') {
      setFormData(prev => ({ ...prev, isActive: value === 'Active' }))
    } else {
      setFormData(prev => ({ ...prev, [name]: value }))
    }

    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: undefined }))
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <VStack spacing={4}>
        <FormControl isInvalid={!!errors.username} isRequired>
          <FormLabel>Username</FormLabel>
          <Input
            name="username"
            value={formData.username}
            onChange={handleChange}
            placeholder="Enter username"
            onBlur={() => validateForm()}
          />
          <FormErrorMessage>{errors.username}</FormErrorMessage>
        </FormControl>

        <FormControl isInvalid={!!errors.email} isRequired>
          <FormLabel>Email</FormLabel>
          <Input
            name="email"
            type="email"
            value={formData.email}
            onChange={handleChange}
            placeholder="Enter email address"
            onBlur={() => validateForm()}
          />
          <FormErrorMessage>{errors.email}</FormErrorMessage>
        </FormControl>

        <FormControl isInvalid={!!errors.roleId} isRequired>
          <FormLabel>Role</FormLabel>
          <Select
            name="roleId"
            value={formData.roleId}
            onChange={handleChange}
          >
            <option value="">Select Role</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </Select>
          <FormErrorMessage>{errors.roleId}</FormErrorMessage>
        </FormControl>

        <FormControl isInvalid={!!errors.Department} isRequired>
          <FormLabel>Department</FormLabel>
          <Input
            name="Department"
            value={formData.Department}
            onChange={handleChange}
            placeholder="Enter department"
            onBlur={() => validateForm()}
          />
          <FormErrorMessage>{errors.Department}</FormErrorMessage>
        </FormControl>

        <FormControl isInvalid={!!errors.phone}>
          <FormLabel>Phone Number</FormLabel>
          <InputGroup>
            <InputLeftAddon>+1</InputLeftAddon>
            <Input
              name="phone"
              type="tel"
              value={formData.phone}
              onChange={handleChange}
              placeholder="Enter 10-digit number"
              maxLength={10}
              pattern="\d{10}"
            />
          </InputGroup>
          <FormErrorMessage>{errors.phone}</FormErrorMessage>
        </FormControl>

        <FormControl isInvalid={!!errors.location} isRequired>
          <FormLabel>Location</FormLabel>
          <Input
            name="location"
            value={formData.location}
            onChange={handleChange}
            placeholder="City, Country"
            onBlur={() => validateForm()}
          />
          <FormErrorMessage>{errors.location}</FormErrorMessage>
        </FormControl>

        <FormControl>
          <FormLabel>Status</FormLabel>
          <Select
            name="isActive"
            value={formData.isActive ? 'Active' : 'Inactive'}
            onChange={handleChange}
          >
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
          </Select>
        </FormControl>

        <HStack spacing={3} width="full" justify="flex-end" pt={4}>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="submit" colorScheme="vrv">
            {user ? 'Update' : 'Create'} User
          </Button>
        </HStack>
      </VStack>
    </form>
  )
}

UserForm.propTypes = {
  user: PropTypes.shape({
    username: PropTypes.string,
    email: PropTypes.string,
    role: PropTypes.shape({
      id: PropTypes.number,
      name: PropTypes.string,
    }),
    Department: PropTypes.string,
    phone: PropTypes.string,
    location: PropTypes.string,
    isActive: PropTypes.bool,
  }),
  onSubmit: PropTypes.func.isRequired,
  onCancel: PropTypes.func.isRequired,
}

export default UserForm