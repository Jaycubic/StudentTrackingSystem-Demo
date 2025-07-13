import { useState, useEffect } from 'react';
import {
  Box,
  Button,
  Table,
  Thead,
  Tbody,
  Tr,
  Th,
  Td,
  HStack,
  VStack,
  useDisclosure,
  Flex,
  Text,
  Card,
  useToast,
  useColorModeValue,
  Modal,
  ModalOverlay,
  ModalContent,
  ModalHeader,
  ModalBody,
  ModalCloseButton,
} from '@chakra-ui/react';
import {
  PlusIcon,
  MapPinIcon,
  BuildingOfficeIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import { departmentService } from '../services/departmentService';
import { locationService } from '../services/locationService';
import { organizationService } from '../services/organizationService';
import { userService } from '../services/userService';
import UserForm from '../components/users/UserForm';
import AssignCounterForm from './AssignCounterForm';
import { format } from 'date-fns';

function Services() {
  const [departments, setDepartments] = useState([]);
  const [locations, setLocations] = useState([]);
  const [organizations, setOrganizations] = useState([]);
  const [users, setUsers] = useState([]);
  const [selectedModal, setSelectedModal] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedUser, setSelectedUser] = useState(null);
  const [userToDelete, setUserToDelete] = useState(null);
  const { isOpen: isModalOpen, onOpen: onModalOpen, onClose: onModalClose } = useDisclosure();
  const { isOpen: isAssignOpen, onOpen: onAssignOpen, onClose: onAssignClose } = useDisclosure();
  const { isOpen: isUserFormOpen, onOpen: onUserFormOpen, onClose: onUserFormClose } = useDisclosure();
  const { isOpen: isDeleteOpen, onOpen: openDelete, onClose: closeDelete } = useDisclosure();
  const toast = useToast();
  const bgColor = useColorModeValue('white', 'gray.800');
  const textColor = useColorModeValue('gray.600', 'gray.300');
  const headerBg = useColorModeValue('gray.50', 'gray.700');
  const borderColor = useColorModeValue('gray.200', 'gray.600');

  useEffect(() => {
    loadData();
    loadUsers();
  }, []);

  const loadData = async () => {
    setIsLoading(true);
    try {
      setDepartments(await departmentService.getDepartments());
      setLocations(await locationService.getLocations());
      setOrganizations(await organizationService.getOrganizations());
    } catch {
      toast({ title: 'Error loading data', status: 'error', duration: 3000 });
    } finally {
      setIsLoading(false);
    }
  };

  const loadUsers = async () => {
    try {
      const allUsers = await userService.getUsers();
      const userRoleUsers = allUsers.filter(u => u.Role?.name.toLowerCase() === 'user');
      setUsers(userRoleUsers);
    } catch {
      toast({ title: 'Error loading users', status: 'error', duration: 3000 });
    }
  };

  const openModal = (type) => {
    setSelectedModal(type);
    onModalOpen();
  };

  const handleAssignSubmit = async (data) => {
    try {
      await userService.createUser(data);
      loadUsers();
      onAssignClose();
    } catch {
      toast({ title: 'Error assigning counter', status: 'error', duration: 3000 });
    }
  };

  const handleEditUser = (user) => {
    setSelectedUser({
      id: user.id,
      employeeCode: user.UserID.toString(),
      employeeName: user.username,
      department: user.Department,
      username: user.username,
      email: user.email,
      roleId: user.roleId,
    });
    onUserFormOpen();
  };

  const handleUserSubmit = async (data) => {
    try {
      if (selectedUser) {
        await userService.updateUser(selectedUser.id, data);
      }
      loadUsers();
      onUserFormClose();
    } catch {
      toast({ title: 'Error saving user', status: 'error', duration: 3000 });
    }
  };

  const handleDeleteClick = (user) => {
    setUserToDelete(user);
    openDelete();
  };

  const handleDeleteConfirm = async () => {
    try {
      await userService.deleteUser(userToDelete.id);
      toast({ title: 'User deleted', status: 'success', duration: 3000 });
      loadUsers();
      closeDelete();
    } catch {
      toast({ title: 'Error deleting user', status: 'error', duration: 3000 });
    }
  };

  const formatDate = date => {
    try { return format(new Date(date), 'MMM dd, yyyy'); }
    catch { return 'N/A'; }
  };

  const renderTable = () => {
    const data = selectedModal === 'department' ? departments : selectedModal === 'location' ? locations : organizations;
    const columns = selectedModal === 'department' ? 
      ['ID', 'Name', 'Location', 'HOD Name', 'HOD Email', 'Created At'] :
      selectedModal === 'location' ?
      ['ID', 'Name', 'Organization', 'Device ID', 'Created At'] :
      ['ID', 'Name', 'Address', 'Phone Number', 'Email', 'Created At'];

    return (
      <Box overflowX="auto">
        <Table>
          <Thead bg={headerBg}>
            <Tr>
              {columns.map((col, index) => (
                <Th key={index} borderColor={borderColor}>{col}</Th>
              ))}
            </Tr>
          </Thead>
          <Tbody>
            {isLoading ? (
              <Tr>
                <Td colSpan={columns.length} textAlign="center" py={8} borderColor={borderColor}>
                  Loading...
                </Td>
              </Tr>
            ) : data.length === 0 ? (
              <Tr>
                <Td colSpan={columns.length} textAlign="center" py={8} borderColor={borderColor}>
                  No {selectedModal}s found
                </Td>
              </Tr>
            ) : (
              data.map(item => (
                <Tr key={item.id}>
                  <Td borderColor={borderColor}>{item.id}</Td>
                  <Td borderColor={borderColor}>
                    {selectedModal === 'department' ? item.departmentName : selectedModal === 'location' ? item.locationName : item.name}
                  </Td>
                  {selectedModal === 'department' && (
                    <>
                      <Td borderColor={borderColor}>{item.locationName}</Td>
                      <Td borderColor={borderColor}>{item.hodName || 'N/A'}</Td>
                      <Td borderColor={borderColor}>{item.hodEmail || 'N/A'}</Td>
                    </>
                  )}
                  {selectedModal === 'location' && (
                    <>
                      <Td borderColor={borderColor}>{item.OrganizationName}</Td>
                      <Td borderColor={borderColor}>{item.DeviceId}</Td>
                    </>
                  )}
                  {selectedModal === 'organization' && (
                    <>
                      <Td borderColor={borderColor}>{item.address}</Td>
                      <Td borderColor={borderColor}>{item.phoneNumber}</Td>
                      <Td borderColor={borderColor}>{item.email}</Td>
                    </>
                  )}
                  <Td borderColor={borderColor}>{formatDate(item.createdAt)}</Td>
                </Tr>
              ))
            )}
          </Tbody>
        </Table>
      </Box>
    );
  };

  return (
    <Box p={8}>
      <Card variant="outline" bg={bgColor} border="1px solid" borderColor="#304945" overflow="hidden">
        <Box px={6} py={4}>
          <Flex justify="space-between" align="center" mb={4}>
            <Text fontSize="2xl" fontWeight="bold">Services</Text>
            <HStack spacing={3}>
              <Button leftIcon={<MapPinIcon className="h-5 w-5" />} onClick={() => openModal('location')} colorScheme="teal">
                Location
              </Button>
              <Button leftIcon={<BuildingOfficeIcon className="h-5 w-5" />} onClick={() => openModal('organization')} colorScheme="teal">
                Organization
              </Button>
              <Button leftIcon={<UsersIcon className="h-5 w-5" />} onClick={() => openModal('department')} colorScheme="teal">
                Department
              </Button>
              <Button leftIcon={<PlusIcon className="h-5 w-5" />} onClick={onAssignOpen} colorScheme="blue">
                Assign Counter
              </Button>
            </HStack>
          </Flex>
          <Text color={textColor} fontSize="sm" mb={4}>
            Manage locations, organizations, and departments
          </Text>
        </Box>

        <Box mt={8}>
          <Text fontSize="xl" fontWeight="bold" mb={4}>Assigned Users</Text>
          <Box overflowX="auto">
            <Table>
              <Thead bg={headerBg}>
                <Tr>
                  <Th borderColor={borderColor}>ID</Th>
                  <Th borderColor={borderColor}>Name</Th>
                  <Th borderColor={borderColor}>Department</Th>
                  <Th borderColor={borderColor}>Email</Th>
                  <Th borderColor={borderColor}>Actions</Th>
                </Tr>
              </Thead>
              <Tbody>
                {users.length === 0 ? (
                  <Tr>
                    <Td colSpan={5} textAlign="center" py={8} borderColor={borderColor}>
                      No users assigned
                    </Td>
                  </Tr>
                ) : (
                  users.map(user => (
                    <Tr key={user.id}>
                      <Td borderColor={borderColor}>{user.id}</Td>
                      <Td borderColor={borderColor}>{user.username}</Td>
                      <Td borderColor={borderColor}>{user.Department}</Td>
                      <Td borderColor={borderColor}>{user.email}</Td>
                      <Td borderColor={borderColor}>
                        <HStack spacing={2}>
                          <Button size="sm" onClick={() => handleEditUser(user)}>Edit</Button>
                          <Button size="sm" colorScheme="red" onClick={() => handleDeleteClick(user)}>Delete</Button>
                        </HStack>
                      </Td>
                    </Tr>
                  ))
                )}
              </Tbody>
            </Table>
          </Box>
        </Box>
      </Card>

      <Modal isOpen={isModalOpen} onClose={onModalClose} size="xl">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{selectedModal ? selectedModal.charAt(0).toUpperCase() + selectedModal.slice(1) : ''}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <HStack spacing={3} mb={4} justify="flex-end">
              <Button leftIcon={<PlusIcon className="h-5 w-5" />} colorScheme="blue">
                Add
              </Button>
            </HStack>
            {selectedModal && renderTable()}
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal isOpen={isAssignOpen} onClose={onAssignClose} size="lg">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Assign Counter</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <AssignCounterForm departments={departments} onSubmit={handleAssignSubmit} onCancel={onAssignClose} />
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal isOpen={isUserFormOpen} onClose={onUserFormClose} title={selectedUser ? 'Edit User' : 'Add New User'}>
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>{selectedUser ? 'Edit User' : 'Add New User'}</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <UserForm user={selectedUser} onSubmit={handleUserSubmit} onCancel={onUserFormClose} />
          </ModalBody>
        </ModalContent>
      </Modal>

      <Modal isOpen={isDeleteOpen} onClose={closeDelete} title="Delete User">
        <ModalOverlay />
        <ModalContent>
          <ModalHeader>Delete User</ModalHeader>
          <ModalCloseButton />
          <ModalBody>
            <Box>
              <Text mb={4}>Are you sure you want to delete {userToDelete?.username}? This cannot be undone.</Text>
              <HStack spacing={3} justify="flex-end">
                <Button variant="outline" onClick={closeDelete}>Cancel</Button>
                <Button colorScheme="red" onClick={handleDeleteConfirm}>Delete</Button>
              </HStack>
            </Box>
          </ModalBody>
        </ModalContent>
      </Modal>
    </Box>
  );
}

export default Services;
